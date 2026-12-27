import { randomUUID } from 'node:crypto';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { CheckoutDesign } from '@prisma/client';
import { prisma } from '@/lib/db';
import { loadMerchantContext } from '@/lib/gateway/context';
import { belongsHere } from '@/lib/domains/origin';
import { resolveMethods } from '@/lib/gateway/resolve';
import { previewMethods, takesPayments } from '@/lib/receiving';
import { priceRange } from '@/lib/items';
import { itemChoices } from '@/components/checkout/item-choices';
import { inStock } from '@/lib/shipping';
import { canUseDesign, entitlementsFor } from '@/lib/entitlements';
import { activeBump } from '@/lib/offers';
import { ALL_DESIGNS } from '@/lib/checkout/design-copy';
import { CheckoutShell, TrustBadges } from '@/components/checkout/shell';
import { loadPopups } from '@/lib/sales-popups-data';
import { SalesPopups } from '@/components/checkout/sales-popups';
import { AdTracking } from '@/components/checkout/ad-tracking';
import { CheckoutView, shellWidthFor } from '@/components/checkout/designs';
import { asRecord, readCustomFields } from '@/lib/checkout/form-helpers';

type Params = { account: string; product: string };
type Search = { embed?: string; design?: string; from?: string; coupon?: string };

// Checkout pages are per-buyer and price-sensitive; never served from a cache.
export const dynamic = 'force-dynamic';

async function load(params: Params) {
  const account = await prisma.account.findUnique({ where: { slug: params.account } });
  if (!account || account.suspendedAt || !(await belongsHere(account.id))) return null;

  const product = await prisma.product.findUnique({
    where: { accountId_slug: { accountId: account.id, slug: params.product } },
    include: { variants: { where: { active: true }, orderBy: { position: 'asc' } } },
  });
  // Link products only open through their payment link, which enforces expiry.
  if (!product || product.linkOnly) return null;

  return { account, product };
}

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  const params = await props.params;
  const data = await load(params);
  if (!data) return { title: 'Not found' };
  return {
    title: `${data.product.name} · ${data.account.name}`,
    description: data.product.description?.replace(/<[^>]*>/g, ' ').slice(0, 160),
    robots: { index: false, follow: false },
  };
}

/**
 * A layout override for previewing, honest about the plan gate.
 *
 * Merchants want to see a layout on their own product before committing to it,
 * and `?design=HERO` is the cheapest way to offer that. It is still a URL
 * anyone can type, so it is checked against the account entitlements rather
 * than trusted: a Starter merchant linking buyers to `?design=HERO` gets
 * Classic, the same as if they had never asked.
 */
function requestedDesign(
  search: Search | undefined,
  account: Parameters<typeof entitlementsFor>[0],
): CheckoutDesign | null {
  const raw = search?.design?.toUpperCase();
  if (!raw) return null;
  const design = ALL_DESIGNS.find((d) => d === raw);
  if (!design) return null;
  return canUseDesign(entitlementsFor(account), design) ? design : null;
}

export default async function CheckoutPage(
  props: {
    params: Promise<Params>;
    searchParams?: Promise<Search>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const data = await load(params);
  if (!data) notFound();

  const { account } = data;
  const { variants, ...row } = data.product;
  const range = priceRange(row, variants);
  const product = { ...row, priceCents: range.from, priceVaries: range.varies };
  const embedded = searchParams?.embed === '1';
  const ctx = await loadMerchantContext(account.id);
  const storeName = ctx.notifications.storeName || account.name;

  // An inactive product, or one that has sold out, gets an honest page rather
  // than a checkout that fails after the buyer has typed their details in.
  if (!product.active || !inStock(product)) {
    return (
      <CheckoutShell profile={ctx.profile} embedded={embedded}>
        <div
          style={{
            background: 'var(--mp-card)',
            border: '1px solid var(--mp-border)',
            borderRadius: 'var(--mp-radius)',
            padding: 28,
            textAlign: 'center',
          }}
        >
          <h1 style={{ margin: 0, fontSize: 20 }}>
            {product.active ? 'Sold out' : 'This is not available'}
          </h1>
          <p style={{ margin: '10px 0 0', fontSize: 14, color: 'var(--mp-text-muted)' }}>
            {product.active
              ? `${product.name} is out of stock right now.`
              : `${storeName} is not selling this at the moment.`}
          </p>
          {ctx.notifications.supportEmail ? (
            <p style={{ margin: '16px 0 0', fontSize: 13 }}>
              <a href={`mailto:${ctx.notifications.supportEmail}`} style={{ color: 'var(--mp-primary)' }}>
                Contact {storeName}
              </a>
            </p>
          ) : null}
        </div>
      </CheckoutShell>
    );
  }

  const preview = !takesPayments(account);
  const methods = preview ? previewMethods() : resolveMethods(ctx, product, { amountCents: range.highest });
  const popups = preview ? null : await loadPopups(account.id, ctx.profile.salesPopups);

  // Coming from an upsell: prefill name and email from the order they just
  // placed. The order is found by its unguessable nonce and must belong to
  // this store, so the buyer's details never travel in the URL.
  let prefill: { name: string; email: string } | null = null;
  const from = typeof searchParams?.from === 'string' ? searchParams.from.slice(0, 64) : '';
  if (from.length >= 16) {
    const previous = await prisma.order.findUnique({
      where: { nonce: from },
      select: { accountId: true, buyerName: true, buyerEmail: true },
    });
    if (previous && previous.accountId === account.id) {
      prefill = { name: previous.buyerName, email: previous.buyerEmail };
    }
  }
  const bump = activeBump(ctx.profile.bump, entitlementsFor(account).offers);
  const design = requestedDesign(searchParams, account) ?? ctx.profile.design;
  const profile = design === ctx.profile.design ? ctx.profile : { ...ctx.profile, design };

  const ads = preview ? null : (
    <AdTracking account={account} name="checkout" id={randomUUID()} amountCents={product.priceCents} currency={product.currency} product={product} embedded={embedded} />
  );

  return (
    <CheckoutShell profile={profile} width={shellWidthFor(design)} embedded={embedded}>
      {embedded ? ads : null}
      <CheckoutView
        profile={profile}
        product={product}
        storeName={storeName}
        supportEmail={ctx.notifications.supportEmail}
        trust={design === 'TRUST' ? null : <TrustBadges profile={profile} />}
        form={{
          productId: product.id,
          productName: product.name,
          currency: product.currency,
          priceCents: product.priceCents,
          ...itemChoices(row, variants),
          methods,
          preview,
          fieldVisibility: asRecord(ctx.profile.fieldVisibility),
          customFields: readCustomFields(ctx.profile.customFields),
          requiresShipping: product.requiresShipping,
          embedded,
          bump: bump
            ? {
                headline: bump.headline,
                title: bump.title,
                description: bump.description,
                priceCents: bump.priceCents,
                originalPriceCents: bump.originalPriceCents,
                imageUrl: bump.imageUrl,
                badge: bump.badge,
              }
            : null,
          prefill,
          couponPrefill:
            typeof searchParams?.coupon === 'string' ? searchParams.coupon.trim().toUpperCase().slice(0, 64) : '',
          guarantee: ctx.profile.guaranteeText
            ? {
                title: ctx.profile.guaranteeTitle,
                text: ctx.profile.guaranteeText,
                days: ctx.profile.guaranteeDays,
              }
            : null,
        }}
      />
      {popups && !embedded ? <SalesPopups items={popups.items} settings={popups.settings} /> : null}
      {embedded ? null : ads}
    </CheckoutShell>
  );
}
