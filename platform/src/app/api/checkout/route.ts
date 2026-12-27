import { randomUUID } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { loadMerchantContext } from '@/lib/gateway/context';
import { resolveMethods } from '@/lib/gateway/resolve';
import { initiate, nextUrlFor } from '@/lib/gateway/initiate';
import { createOrder } from '@/lib/orders';
import { chooseItem } from '@/lib/items';
import { env } from '@/lib/env';
import { originHere } from '@/lib/domains/origin';
import { assessCheckout, recordBlocked, requestOrigin } from '@/lib/fraud/assess';
import { needsEmailCode } from '@/lib/fraud/score';
import { deviceHashFor, emailTokenValid } from '@/lib/checkout-code';
import { emailAvailable } from '@/lib/notifications/transport';
import { TOO_MANY, tooMany } from '@/lib/throttle';
import { answersFrom, missingBuyerField, readCustomFields } from '@/lib/checkout/custom-fields';
import { asRecord } from '@/lib/checkout/form-helpers';
import { allowedOnLink, linkOpenForCheckout } from '@/lib/payment-links';
import { takesPayments } from '@/lib/receiving';

export const dynamic = 'force-dynamic';

const schema = z.object({
  productId: z.string().min(1),
  paymentMethod: z.string().min(1).max(64),
  buyerName: z.string().trim().min(1).max(190),
  buyerEmail: z.string().trim().email().max(190),
  buyerPhone: z.string().trim().max(64).optional(),
  buyerCountry: z.string().trim().max(8).optional(),
  buyerState: z.string().trim().max(120).optional(),
  buyerCity: z.string().trim().max(120).optional(),
  buyerPostalCode: z.string().trim().max(32).optional(),
  buyerAddress1: z.string().trim().max(255).optional(),
  buyerAddress2: z.string().trim().max(255).optional(),
  buyerCompany: z.string().trim().max(190).optional(),
  buyerNote: z.string().trim().max(2000).optional(),
  couponCode: z.string().trim().max(64).optional(),
  giftCardCode: z.string().trim().max(32).optional(),
  giftCardCountry: z.string().trim().max(8).optional(),
  renewalOfRef: z.string().trim().max(32).optional(),
  variantId: z.string().max(64).optional(),
  quantity: z.coerce.number().optional(),
  orderBump: z.boolean().optional(),
  emailToken: z.string().max(200).optional(),
});

const DEVICE_COOKIE = 'mp_device';

/**
 * Create an order and hand the buyer whatever comes next.
 *
 * Nothing on the request is trusted for money: the price comes from the
 * product row, the discount from the coupon table, and the chosen rail has to
 * appear in the list this buyer would actually have been shown. A crafted POST
 * cannot buy a $500 product for a dollar, nor pay through a rail the merchant
 * has switched off or their plan does not include.
 */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Malformed request.' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: issue ? `${issue.path.join('.') || 'Form'}: ${issue.message}` : 'Check the form.' },
      { status: 400 },
    );
  }
  const input = parsed.data;
  // Generous: a whole phone network can share one address.
  if (await tooMany('checkout', requestOrigin(request).ip, 60, 10)) return NextResponse.json({ error: TOO_MANY }, { status: 429 });

  const found = await prisma.product.findUnique({ where: { id: input.productId }, include: { variants: true } });
  const { variants = [], ...product } = found ?? ({} as NonNullable<typeof found>);
  if (!found || !product.active) {
    return NextResponse.json({ error: 'That product is no longer available.' }, { status: 404 });
  }
  const item = chooseItem(product, variants, input);
  if (!item.ok) return NextResponse.json({ error: item.error }, { status: item.status });

  // A link product is only payable while its link is open, and only through
  // the rails the link allows; the amount is the merchant's, so no coupon or bump.
  const link = product.linkOnly ? await prisma.paymentLink.findUnique({ where: { productId: product.id } }) : null;
  if (product.linkOnly) {
    if (!link) return NextResponse.json({ error: 'This payment link is no longer available.' }, { status: 404 });
    const gate = await linkOpenForCheckout(link);
    if (!gate.open) return NextResponse.json({ error: gate.reason }, { status: 410 });
    input.couponCode = undefined;
    input.orderBump = false;
  }

  const ctx = await loadMerchantContext(product.accountId);
  if (ctx.account.suspendedAt || !takesPayments(ctx.account)) {
    return NextResponse.json({ error: 'This store is not accepting payments.' }, { status: 403 });
  }

  // The authority on which rails exist is the same function the page used to
  // draw them, so the two can never disagree.
  const available = allowedOnLink(resolveMethods(ctx, product, { buyerCountry: input.buyerCountry, amountCents: item.subtotalCents }), link);
  const chosen = available.find((m) => m.key === input.paymentMethod);
  if (!chosen) {
    return NextResponse.json(
      { error: 'That payment method is not available. Please pick another.' },
      { status: 409 },
    );
  }
  if (chosen.requiresGiftCard && !input.giftCardCode) {
    return NextResponse.json({ error: 'Enter the gift card code.' }, { status: 400 });
  }

  // A renewal extends an existing order rather than starting a fresh clock.
  let renewalOfId: string | undefined;
  if (input.renewalOfRef) {
    const previous = await prisma.order.findFirst({
      where: { ref: input.renewalOfRef, accountId: product.accountId, status: 'PAID' },
      select: { id: true },
    });
    renewalOfId = previous?.id;
  }

  // The page marks required fields too, but only this check can be relied on.
  // A renewal does not ask again: the first order has the answers.
  const given = body as Record<string, unknown>;
  const missing = renewalOfId ? null : missingBuyerField(asRecord(ctx.profile.fieldVisibility), given, product.requiresShipping);
  if (missing) return NextResponse.json({ error: `Please fill in "${missing}".` }, { status: 400 });
  const custom = answersFrom(readCustomFields(ctx.profile.customFields), given, !renewalOfId);
  if (custom.error) return NextResponse.json({ error: custom.error }, { status: 400 });
  const customFields = custom.answers;

  // Fraud screening happens before the order exists, so a refused checkout
  // never sends the merchant a new-order alert or a webhook.
  const client = requestOrigin(request);
  const knownDevice = request.cookies.get(DEVICE_COOKIE)?.value ?? '';
  const deviceId = /^[0-9a-f-]{36}$/.test(knownDevice) ? knownDevice : randomUUID();
  const deviceHash = deviceHashFor(product.accountId, deviceId);
  const risk = await assessCheckout({
    accountId: product.accountId,
    email: input.buyerEmail,
    name: input.buyerName,
    amountCents: item.subtotalCents,
    buyerCountry: input.buyerCountry,
    paymentMethod: chosen.key,
    ip: client.ip,
    ipCountry: client.ipCountry,
    phone: input.buyerPhone,
    deviceHash,
  }).catch(() => null);
  if (risk?.blocked) {
    await recordBlocked({
      accountId: product.accountId,
      productId: product.id,
      email: input.buyerEmail,
      ip: client.ip,
      country: input.buyerCountry,
      ipCountry: client.ipCountry,
      amountCents: item.subtotalCents,
      currency: product.currency,
      assessment: risk,
    });
    // Deliberately vague: telling a fraudster which rule fired teaches them
    // how to get past it.
    return NextResponse.json(
      { error: 'We could not accept this order. Please contact the seller if you think this is a mistake.' },
      { status: 403 },
    );
  }

  // Large or risky orders prove their email first, if the store asks for it.
  // With no mail server nobody could ever pass, so the step is skipped.
  const mustVerify = Boolean(
    risk && emailAvailable() && needsEmailCode(risk.settings, { amountCents: item.subtotalCents, level: risk.level }),
  );
  if (mustVerify && !emailTokenValid(input.emailToken, product.accountId, input.buyerEmail)) {
    return NextResponse.json({ verifyEmail: true, error: 'Please confirm your email address to continue.' }, { status: 403 });
  }

  const order = await createOrder({
    accountId: product.accountId,
    product,
    variant: item.variant,
    quantity: item.quantity,
    buyerName: input.buyerName,
    buyerEmail: input.buyerEmail,
    buyerPhone: input.buyerPhone,
    buyerCountry: input.buyerCountry,
    buyerState: input.buyerState,
    buyerCity: input.buyerCity,
    buyerPostalCode: input.buyerPostalCode,
    buyerAddress1: input.buyerAddress1,
    buyerAddress2: input.buyerAddress2,
    buyerCompany: input.buyerCompany,
    buyerNote: input.buyerNote,
    couponCode: input.couponCode,
    paymentMethod: chosen.key,
    giftCardCode: input.giftCardCode,
    giftCardCountry: input.giftCardCountry,
    customFields,
    renewalOfId,
    paymentLink: link ? { id: link.id, token: link.token, externalId: link.externalId, metadata: link.metadata } : null,
    orderBump: input.orderBump === true,
    risk: risk?.enabled ? { score: risk.score, level: risk.level, reasons: risk.reasons } : null,
    buyerIp: client.ip,
    ipCountry: client.ipCountry,
    deviceHash,
    userAgent: request.headers.get('user-agent'),
  });
  if (mustVerify) {
    await prisma.orderEvent.create({
      data: { orderId: order.id, type: 'email_verified', actor: 'buyer', note: `Entered the code sent to ${order.buyerEmail}.` },
    });
  }

  const origin = env.checkoutUrl || new URL(request.url).origin;
  const home = await originHere(product.accountId);
  const result = await initiate({ order, product, ctx, methodKey: chosen.key, origin, home });

  if (result.kind === 'error') {
    // The order already exists, so leave a trace of why the buyer bounced —
    // a dead end nobody can see is a dead end nobody fixes.
    await prisma.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'initiate_failed',
        actor: 'system',
        note: result.message,
        meta: { method: chosen.key },
      },
    });
    return NextResponse.json({ error: result.message }, { status: 502 });
  }

  const url = nextUrlFor(result, order, home);
  if (!url) {
    return NextResponse.json({ error: 'Could not start that payment.' }, { status: 502 });
  }

  // Chat and instruction rails have nothing to settle yet, so the buyer is
  // told what to do and the order waits for a human.
  if (result.kind === 'chat') {
    await prisma.order.update({
      where: { id: order.id },
      data: { status: 'AWAITING_VERIFICATION' },
    });
  }

  const response = NextResponse.json({ url, ref: order.ref });
  response.cookies.set(DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/checkout',
    maxAge: 180 * 86_400,
  });
  return response;
}
