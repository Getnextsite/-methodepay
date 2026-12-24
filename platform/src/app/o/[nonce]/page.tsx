import { priceRange } from '@/lib/items';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import type { OrderStatus } from '@prisma/client';
import { prisma } from '@/lib/db';
import { loadMerchantContext } from '@/lib/gateway/context';
import { onlyThisStore } from '@/lib/domains/origin';
import { decryptSecret } from '@/lib/crypto';
import { formatMoney, fromCents } from '@/lib/money';
import { cleanHtml } from '@/lib/html';
import { safeHref } from '@/lib/safe-href';
import { trackingUrl } from '@/lib/shipping';
import { CheckoutShell, Card, MerchantHeader, PolicyFooter } from '@/components/checkout/shell';
import { AdTracking } from '@/components/checkout/ad-tracking';
import { AdFrame } from '@/components/checkout/ad-frame';
import { loadAds, paidRecently } from '@/lib/ads/data';
import { adItem } from '@/lib/ads/settings';
import { CopyField } from '@/components/checkout/copy-field';
import { OrderSummary } from '@/components/checkout/order-summary';
import { AutoRefresh } from '@/components/checkout/auto-refresh';
import { checkOrderOnChainWithin, dueForCheck, storedCheck } from '@/lib/chain/reconcile';
import { UpsellCard, type UpsellOffer } from '@/components/checkout/upsell';
import { entitlementsFor } from '@/lib/entitlements';
import { parseUpsell } from '@/lib/offers';
import { STATUS_LABELS } from '@/lib/confirmation/profile';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Your order', robots: { index: false } };

const HEADLINES: Record<OrderStatus, { title: string; body: string }> = {
  PAID: {
    title: 'Payment confirmed',
    body: 'Thank you. Everything below is yours, and a copy is on its way to your inbox.',
  },
  AWAITING_VERIFICATION: {
    title: 'Waiting on the seller',
    body: 'Your payment has been reported and is being verified. You will get an email the moment it is confirmed.',
  },
  PENDING: {
    title: 'Payment not finished',
    body: 'We have your order but no payment yet. You can still complete it.',
  },
  REFUNDED: {
    title: 'This order was refunded',
    body: 'Depending on your bank or wallet, the money can take a few business days to arrive.',
  },
  CANCELLED: {
    title: 'This order was cancelled',
    body: 'Nothing was charged. Start again if you still want it.',
  },
  EXPIRED: {
    title: 'This order expired',
    body: 'It was not completed in time. Start a new one and it will work.',
  },
};

export default async function OrderStatusPage(
  props: {
    params: Promise<{ nonce: string }>;
    searchParams: Promise<{ paid?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let order = await prisma.order.findUnique({
    where: { nonce: params.nonce },
    include: { product: true },
  });
  if (!order) notFound();
  await onlyThisStore(order.accountId);

  // A crypto payment still waiting for confirmations: look again now.
  if (dueForCheck(order)) {
    await checkOrderOnChainWithin(order.id, 6000);
    order = (await prisma.order.findUnique({ where: { nonce: params.nonce }, include: { product: true } }))!;
  }
  const chain = storedCheck(order.meta);
  const watching = order.status === 'AWAITING_VERIFICATION' && !!chain && ['pending', 'not_found', 'error'].includes(chain.status);

  const ctx = await loadMerchantContext(order.accountId);
  const storeName = ctx.notifications.storeName || ctx.account.name;

  // A merchant redirect target wins over our own page, as it did in the plugin:
  // many sellers send buyers straight into a members area.
  const onward = safeHref(order.product.thanksRedirectUrl);
  const freshSale = order.status === 'PAID' && (await paidRecently(order.id));
  if (order.status === 'PAID' && onward) {
    const ads = freshSale ? await loadAds(order.accountId) : null;
    if (!ads) redirect(onward);
    // The ad accounts hear about the sale first; the buyer is moved on within four seconds.
    return (
      <CheckoutShell profile={ctx.profile}>
        <Card>
          <h1 style={{ margin: 0, fontSize: 20 }}>Payment confirmed</h1>
          <p style={{ margin: '10px 0 0', fontSize: 14 }}>
            <a href={onward} style={{ color: 'var(--mp-primary)' }}>
              Continue to {storeName}
            </a>
          </p>
        </Card>
        <AdFrame
          store={ctx.account.slug}
          askConsent={ads.askConsent}
          goTo={onward}
          event={{ name: 'purchase', id: order.ref, value: Number(fromCents(order.amountCents, order.currency)), currency: order.currency, ...adItem(order.product) }}
        />
      </CheckoutShell>
    );
  }

  const confirmation = await prisma.paymentConfirmation.findUnique({
    where: { orderId: order.id },
    select: { status: true, infoRequest: true, decisionNote: true },
  });
  const copy =
    confirmation?.status === 'INFO_REQUESTED'
      ? { title: 'The seller needs more information', body: confirmation.infoRequest ?? 'Open the payment page to answer.' }
      : confirmation?.status === 'UNDER_REVIEW'
        ? { title: 'Under review', body: 'The seller is checking your payment now. You will get an email as soon as they decide.' }
        : confirmation?.status === 'REJECTED'
          ? { title: 'Payment not confirmed', body: confirmation.decisionNote ?? 'The seller could not confirm your payment.' }
          : HEADLINES[order.status];
  const accessCode = order.status === 'PAID' ? decryptSecret(order.product.deliveryAccessCodeEnc) : '';
  const tracking = trackingUrl(order.trackingCarrier, order.trackingNumber);
  const upsell = await upsellFor(order, ctx);

  return (
    <CheckoutShell profile={ctx.profile} width="post">
      <MerchantHeader profile={ctx.profile} storeName={storeName} />

      <div className="mp-split mp-split--post">
      <div className="mp-stack">
      <Card>
        {order.status === 'PAID' ? <Tick /> : null}

        <p style={caps}>
          {order.paymentId ? `Payment ID ${order.paymentId} · ` : ''}Order {order.ref}
          {confirmation && confirmation.status !== 'NOT_REQUIRED' && order.status !== 'PAID' ? ` · ${STATUS_LABELS[confirmation.status]}` : ''}
        </p>
        <h1 style={{ margin: '8px 0 0', fontSize: 23, letterSpacing: '-0.02em', whiteSpace: 'pre-line' }}>
          {order.status === 'PAID' && order.product.thanksTitle
            ? order.product.thanksTitle
            : copy.title}
        </h1>
        <p style={{ margin: '9px 0 0', fontSize: 14, lineHeight: 1.65, color: 'var(--mp-text-muted)' }}>
          {searchParams.paid && order.status !== 'PAID'
            ? 'Your payment went through on the provider side. We are waiting for their confirmation to land — this page updates itself when it does, usually within a minute.'
            : copy.body}
        </p>

        {confirmation?.status === 'INFO_REQUESTED' || (order.status === 'PENDING' && confirmation?.status === 'AWAITING_SUBMISSION') ? (
          <a href={`/pay/${order.nonce}`} className="mp-btn" style={{ display: 'block', marginTop: 18, textAlign: 'center', textDecoration: 'none' }}>
            {confirmation.status === 'INFO_REQUESTED' ? 'Send the information' : 'Confirm your payment'}
          </a>
        ) : null}

        {order.status === 'PAID' && order.product.thanksMessage ? (
          <div
            style={{
              marginTop: 18,
              fontSize: 13.5,
              lineHeight: 1.7,
              color: 'var(--mp-text-muted)',
            }}
            dangerouslySetInnerHTML={{ __html: cleanHtml(order.product.thanksMessage) }}
          />
        ) : null}

        {order.status === 'PAID' && safeHref(order.product.deliveryFileUrl) ? (
          <a
            href={safeHref(order.product.deliveryFileUrl)!}
            style={{
              display: 'block',
              marginTop: 18,
              padding: '13px 18px',
              textAlign: 'center',
              fontSize: 14.5,
              fontWeight: 700,
              textDecoration: 'none',
              color: 'var(--mp-primary-contrast)',
              background: 'var(--mp-primary)',
              borderRadius: 'var(--mp-radius-sm)',
            }}
          >
            Download your purchase
          </a>
        ) : null}

        {accessCode ? <CopyField label="Your access details" value={accessCode} /> : null}

        {tracking ? (
          <p style={{ margin: '16px 0 0', fontSize: 13 }}>
            Shipped
            {order.trackingNumber ? ` · ${order.trackingNumber}` : ''} —{' '}
            <a href={tracking} target="_blank" rel="noreferrer" style={{ color: 'var(--mp-primary)' }}>
              track your parcel
            </a>
          </p>
        ) : null}

        {order.status === 'PENDING' || order.status === 'AWAITING_VERIFICATION' ? (
          <a
            href={`/pay/${order.nonce}`}
            style={{
              display: 'block',
              marginTop: 18,
              padding: '12px 18px',
              textAlign: 'center',
              fontSize: 14,
              fontWeight: 600,
              textDecoration: 'none',
              color: 'var(--mp-text)',
              border: '1px solid var(--mp-border-strong)',
              borderRadius: 'var(--mp-radius-sm)',
            }}
          >
            {order.status === 'PENDING' ? 'Complete your payment' : 'See the payment details again'}
          </a>
        ) : null}

        {watching && chain ? (
          <p className="mp-panel mp-note" style={{ marginTop: 18 }}>
            {chain.message} This page refreshes by itself.
          </p>
        ) : null}
        {watching ? <AutoRefresh seconds={45} /> : searchParams.paid && order.status === 'PENDING' ? <AutoRefresh seconds={20} /> : null}

        <div className="mp-order-links">
          <a href={`/o/${order.nonce}/invoice`}>{order.status === 'PAID' ? 'Download receipt' : 'Download invoice'}</a>
          <a href={`/my/${ctx.account.slug}`}>All your orders</a>
        </div>

        {upsell ? <UpsellCard offer={upsell} /> : null}

        {ctx.notifications.supportEmail ? (
          <p style={{ margin: '18px 0 0', fontSize: 12.5, color: 'var(--mp-text-faint)' }}>
            Something wrong? Email{' '}
            <a
              href={`mailto:${ctx.notifications.supportEmail}?subject=Order%20${order.ref}`}
              style={{ color: 'var(--mp-primary)' }}
            >
              {ctx.notifications.supportEmail}
            </a>{' '}
            and quote your Payment ID {order.paymentId ?? order.ref}.
          </p>
        ) : null}
      </Card>
      </div>

      <OrderSummary order={order} product={order.product} />
      </div>

      <PolicyFooter
        profile={ctx.profile}
        storeName={storeName}
        supportEmail={ctx.notifications.supportEmail}
      />
      {freshSale ? (
        <AdTracking account={ctx.account} name="purchase" id={order.ref} amountCents={order.amountCents} currency={order.currency} product={order.product} />
      ) : null}
    </CheckoutShell>
  );
}

/**
 * The post-purchase offer for this order, or null. Only after the buyer has
 * paid or reported paying, only on a plan with offers, and never for the
 * product they just bought.
 */
async function upsellFor(
  order: { status: OrderStatus; productId: string; nonce: string },
  ctx: Awaited<ReturnType<typeof loadMerchantContext>>,
): Promise<UpsellOffer | null> {
  if (order.status !== 'PAID' && order.status !== 'AWAITING_VERIFICATION') return null;
  if (!entitlementsFor(ctx.account).offers) return null;

  const settings = parseUpsell(ctx.profile.upsell);
  if (!settings.enabled || !settings.productId || settings.productId === order.productId) return null;

  const product = await prisma.product.findFirst({
    where: { id: settings.productId, accountId: ctx.account.id, active: true },
    include: { variants: { select: { priceCents: true, active: true } } },
  });
  if (!product) return null;
  const { from: price, varies } = priceRange(product, product.variants);

  return {
    headline: settings.headline,
    title: settings.title || product.name,
    description: settings.description,
    imageUrl: settings.imageUrl || product.imageUrl || '',
    price: `${varies ? 'From ' : ''}${formatMoney(price, product.currency)}`,
    originalPrice:
      settings.originalPriceCents > price
        ? formatMoney(settings.originalPriceCents, product.currency)
        : null,
    acceptLabel: settings.acceptLabel,
    declineLabel: settings.declineLabel,
    // The checkout prefills name and email from this order, found by nonce.
    href: `/c/${ctx.account.slug}/${product.slug}?from=${order.nonce}`,
  };
}

function Tick() {
  return (
    <div
      aria-hidden
      style={{
        width: 44,
        height: 44,
        marginBottom: 14,
        display: 'grid',
        placeItems: 'center',
        borderRadius: 999,
        background: 'color-mix(in srgb, var(--mp-primary) 18%, transparent)',
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
        <path
          d="M4 12.5l5 5L20 6.5"
          stroke="var(--mp-primary)"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

const caps: React.CSSProperties = {
  margin: 0,
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '.07em',
  textTransform: 'uppercase',
  color: 'var(--mp-text-faint)',
};
