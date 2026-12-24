import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { readConfig } from '@/lib/gateway/config';
import { capturePaypal } from '@/lib/gateway/providers/paypal';
import { isTestMode } from '@/lib/gateway/test-mode';
import { claimPayment, markPaid } from '@/lib/orders';
import { env } from '@/lib/env';
import { storeOrigin } from '@/lib/domains/origin';

export const dynamic = 'force-dynamic';

/**
 * PayPal return trip.
 *
 * This is the buyer being redirected back, not a server-to-server webhook, so
 * the query string proves nothing. The order is identified by its unguessable
 * nonce and then the capture is performed against PayPal with the merchant own
 * credentials — PayPal answer is the authority, never the URL. Which PayPal
 * order to capture comes from our own record, not from the token PayPal adds
 * to the address: a buyer could put another payment's token there.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const nonce = url.searchParams.get('order') ?? '';

  const order = await prisma.order.findUnique({
    where: { nonce },
    select: { id: true, nonce: true, accountId: true, status: true, meta: true, amountCents: true, currency: true },
  });

  if (!order) {
    return NextResponse.redirect(`${env.checkoutUrl}/`, { status: 302 });
  }
  // Back to the address they started on.
  const home = url.searchParams.get('own') === '1' ? (await storeOrigin(order.accountId)).origin : env.checkoutUrl;
  // A refunded order stays refunded, however often the buyer comes back here.
  if (order.status === 'PAID' || order.status === 'REFUNDED') {
    return NextResponse.redirect(`${home}/o/${order.nonce}`, { status: 302 });
  }

  const meta = (order.meta ?? {}) as { paypal?: { orderId?: string } };
  const paypalOrderId = meta.paypal?.orderId;
  if (!paypalOrderId) {
    return NextResponse.redirect(`${home}/o/${order.nonce}/cancelled`, { status: 302 });
  }

  const row = await prisma.paymentMethodConfig.findUnique({
    where: { accountId_key: { accountId: order.accountId, key: 'paypal' } },
  });
  const config = readConfig(row, 'paypal');

  // The sandbox answers "paid" for money that does not exist.
  const result = isTestMode('paypal', config)
    ? { ok: false as const, review: false, captureId: undefined, error: 'PayPal is in sandbox (test) mode, so no real money was sent. The order was not marked paid.' }
    : await capturePaypal(config, paypalOrderId, order);

  if (result.ok) {
    await markPaid(order.id, {
      txid: result.captureId,
      actor: 'paypal',
      note: 'Captured through the PayPal Orders API on return.',
    });
    return NextResponse.redirect(`${home}/o/${order.nonce}?paid=1`, { status: 302 });
  }

  if (result.review) {
    await claimPayment(order.id, { reference: result.captureId, channel: 'paypal', note: result.error });
    return NextResponse.redirect(`${home}/o/${order.nonce}`, { status: 302 });
  }

  await prisma.orderEvent.create({
    data: {
      orderId: order.id,
      type: 'capture_failed',
      actor: 'paypal',
      note: result.error ?? 'PayPal did not complete the capture.',
      meta: { paypalOrderId },
    },
  });

  return NextResponse.redirect(`${home}/o/${order.nonce}/cancelled`, { status: 302 });
}
