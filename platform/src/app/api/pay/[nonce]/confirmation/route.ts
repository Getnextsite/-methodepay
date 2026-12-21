import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { checkOrderOnChainWithin } from '@/lib/chain/reconcile';
import { ConfirmationError, recordChannel, submitForm } from '@/lib/confirmation/service';

export const dynamic = 'force-dynamic';

const schema = z.union([
  z.object({
    fields: z.record(z.string().max(40), z.string().max(600)).refine((o) => Object.keys(o).length <= 20),
    idempotencyKey: z.string().min(8).max(80),
    fileIds: z.array(z.string().max(40)).max(10).optional(),
  }),
  z.object({ channel: z.enum(['whatsapp', 'email', 'telegram']) }),
]);

/**
 * The buyer confirming a payment. Keyed on the order's secret link, never on
 * the public Payment ID. It can put a payment in front of the merchant; it
 * cannot mark one paid.
 */
export async function POST(request: Request, props: { params: Promise<{ nonce: string }> }) {
  const params = await props.params;
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(params.nonce)) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });

  try {
    if ('channel' in parsed.data) {
      const result = await recordChannel(params.nonce, parsed.data.channel);
      return NextResponse.json({ ok: true, status: result.status });
    }
    const result = await submitForm(params.nonce, parsed.data.fields, parsed.data.idempotencyKey, parsed.data.fileIds ?? []);
    // A transaction ID on a crypto rail can be checked on chain right away.
    let chain: { status: string; message: string } | null = null;
    let paid = false;
    if (!result.duplicate) {
      const checked = await checkOrderOnChainWithin(result.orderId, 9000);
      if (checked) {
        chain = { status: checked.status, message: checked.message };
        paid = (await prisma.order.findUnique({ where: { id: result.orderId }, select: { status: true } }))?.status === 'PAID';
      }
    }
    return NextResponse.json({ ok: true, status: result.status, duplicate: result.duplicate ?? false, chain, paid });
  } catch (error) {
    if (error instanceof ConfirmationError) {
      return NextResponse.json({ error: error.message, fields: error.fieldErrors ?? null }, { status: error.status });
    }
    throw error;
  }
}
