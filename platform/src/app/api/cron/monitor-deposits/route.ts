import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { monitorDepositsForAccount } from '@/lib/custody/operations';
import { env } from '@/lib/env';

/**
 * Monitor deposits for all merchants.
 * Called daily via Vercel cron.
 *
 * GET /api/cron/monitor-deposits
 */
export async function GET(req: NextRequest) {
  // Verify cron secret
  const secret = req.headers.get('authorization')?.split(' ')[1];
  if (secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!env.custody.autoDepositMonitoring) {
    return NextResponse.json(
      { status: 'disabled', message: 'Auto deposit monitoring is disabled' },
      { status: 200 }
    );
  }

  try {
    // Get all active custody accounts
    const custodyAccounts = await prisma.custodyAccount.findMany({
      where: { status: 'active' },
    });

    const results = [];
    let totalProcessed = 0;
    const allErrors: string[] = [];

    for (const account of custodyAccounts) {
      const result = await monitorDepositsForAccount(account.id);
      results.push({
        custodyAccountId: account.id,
        processed: result.processed,
        errors: result.errors,
      });
      totalProcessed += result.processed;
      allErrors.push(...result.errors);
    }

    return NextResponse.json(
      {
        status: 'completed',
        accounts: custodyAccounts.length,
        depositsProcessed: totalProcessed,
        errors: allErrors,
        details: results,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Monitor deposits cron error:', error);
    return NextResponse.json(
      {
        status: 'error',
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
