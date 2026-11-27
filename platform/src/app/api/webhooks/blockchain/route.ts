import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getProvider } from '@/lib/custody';
import { env } from '@/lib/env';

/**
 * Blockchain event webhook from Fireblocks.
 * Receives deposit/withdrawal notifications and updates order/wallet state.
 *
 * POST /api/webhooks/blockchain
 */
export async function POST(req: NextRequest) {
  if (!env.custody.enabled) {
    return NextResponse.json(
      { error: 'Web3 wallet not enabled' },
      { status: 404 }
    );
  }

  try {
    const body = await req.arrayBuffer();
    const signature = req.headers.get('x-fireblocks-signature');

    if (!signature) {
      return NextResponse.json(
        { error: 'Missing signature header' },
        { status: 401 }
      );
    }

    // Verify webhook signature
    const provider = getProvider();
    const isValid = provider.verifyWebhookSignature(
      Buffer.from(body),
      signature
    );

    if (!isValid) {
      return NextResponse.json(
        { error: 'Invalid signature' },
        { status: 401 }
      );
    }

    // Parse payload
    const payload = JSON.parse(Buffer.from(body).toString('utf-8'));

    // Record the raw event for audit trail
    const externalId = payload.data?.id || `event-${Date.now()}`;
    const eventType = payload.type || 'unknown';

    // Check for duplicate (idempotency)
    const existing = await prisma.blockchainEvent.findUnique({
      where: {
        source_externalId: {
          source: 'fireblocks',
          externalId,
        },
      },
    });

    if (existing) {
      // Already processed
      return NextResponse.json({ status: 'duplicate' }, { status: 200 });
    }

    // Create event record
    await prisma.blockchainEvent.create({
      data: {
        source: 'fireblocks',
        eventType,
        externalId,
        payload,
        processed: false,
      },
    });

    // TODO: Process the event based on type
    // - DEPOSIT_CONFIRMATION: Update Deposit record
    // - WITHDRAWAL_SUCCESS: Update Withdrawal record
    // - WITHDRAWAL_FAILURE: Handle failure

    return NextResponse.json({ status: 'queued' }, { status: 202 });
  } catch (error) {
    console.error('Blockchain webhook error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
