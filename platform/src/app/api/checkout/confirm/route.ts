import { NextResponse } from 'next/server';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { ConfirmationError, recordChannel, submitForm, currentDefinition } from '@/lib/confirmation/service';
import { inputFields, parseDefinition } from '@/lib/confirmation/profile';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

const schema = z.object({
  nonce: z.string().min(10).max(64),
  reference: z.string().trim().max(120).optional(),
  channel: z.enum(['whatsapp', 'email', 'telegram']).optional(),
});

/**
 * The original confirmation endpoint, kept for pages already open in buyers'
 * browsers. It goes through the confirmation engine like everything else.
 */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const { nonce, reference, channel } = parsed.data;
  try {
    if (channel) {
      const result = await recordChannel(nonce, channel);
      return NextResponse.json({ ok: true, status: result.status });
    }
    const order = await prisma.order.findUnique({
      where: { nonce },
      select: { accountId: true, paymentMethod: true, confirmation: { select: { definition: true } } },
    });
    if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    const def = order.confirmation
      ? parseDefinition(order.confirmation.definition)
      : (await currentDefinition(order.accountId, order.paymentMethod ?? '')).definition;
    const field = inputFields(def).find((f) => f.type === 'txid' || f.type === 'reference') ?? inputFields(def)[0];
    const result = await submitForm(nonce, field ? { [field.key]: reference ?? '' } : {}, randomUUID());
    return NextResponse.json({ ok: true, status: result.status });
  } catch (error) {
    if (error instanceof ConfirmationError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
