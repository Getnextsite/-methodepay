import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Where a payment stands, for the buyer's own pages. Needs the secret link. */
export async function GET(_request: Request, { params }: { params: { nonce: string } }) {
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(params.nonce)) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  const order = await prisma.order.findUnique({
    where: { nonce: params.nonce },
    select: { ref: true, paymentId: true, status: true, confirmation: { select: { status: true, infoRequest: true, expiresAt: true } } },
  });
  if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  return NextResponse.json(
    {
      payment_id: order.paymentId,
      order_ref: order.ref,
      payment_status: order.status,
      confirmation_status: order.confirmation?.status ?? 'NOT_REQUIRED',
      information_requested: order.confirmation?.status === 'INFO_REQUESTED' ? order.confirmation.infoRequest : null,
      expires_at: order.confirmation?.expiresAt ?? null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
