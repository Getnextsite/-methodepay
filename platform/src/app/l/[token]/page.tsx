import { randomUUID } from 'node:crypto';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { loadMerchantContext } from '@/lib/gateway/context';
import { belongsHere } from '@/lib/domains/origin';
import { resolveMethods } from '@/lib/gateway/resolve';
import { formatMoney } from '@/lib/money';
import { allowedOnLink, linkOpenForCheckout } from '@/lib/payment-links';
import { previewMethods, takesPayments } from '@/lib/receiving';
import { asRecord, readCustomFields } from '@/lib/checkout/form-helpers';
import { CheckoutShell, TrustBadges } from '@/components/checkout/shell';
import { loadPopups } from '@/lib/sales-popups-data';
import { SalesPopups } from '@/components/checkout/sales-popups';
import { AdTracking } from '@/components/checkout/ad-tracking';
import { CheckoutView, shellWidthFor } from '@/components/checkout/designs';

type Params = { token: string };

export const dynamic = 'force-dynamic';

async function load(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const link = await prisma.paymentLink.findUnique({
    where: { token },
    include: { product: true, account: true },
  });
  if (!link || link.account.suspendedAt || !(await belongsHere(link.accountId))) return null;
  return link;
}

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  const params = await props.params;
  const link = await load(params.token);
  if (!link) return { title: 'Not found' };
  return {
    title: `${link.title} · ${link.account.name}`,
    robots: { index: false, follow: false },
  };
}

export default async function PaymentLinkPage(props: { params: Promise<Params> }) {
  const params = await props.params;
  const link = await load(params.token);
  if (!link) notFound();

  const ctx = await loadMerchantContext(link.accountId);
  const storeName = ctx.notifications.storeName || link.account.name;
  const gate = await linkOpenForCheckout(link);

  if (!gate.open) {
    return (
      <CheckoutShell profile={ctx.profile}>
        <div
          style={{
            background: 'var(--mp-card)',
            border: '1px solid var(--mp-border)',
            borderRadius: 'var(--mp-radius)',
            padding: 28,
            textAlign: 'center',
          }}
        >
          <h1 style={{ margin: 0, fontSize: 20 }}>{gate.reason}</h1>
          <p style={{ margin: '10px 0 0', fontSize: 14, color: 'var(--mp-text-muted)' }}>
            {link.title} · {formatMoney(link.amountCents, link.currency)} · {storeName}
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

  const preview = !takesPayments(ctx.account);
  const methods = preview ? previewMethods() : allowedOnLink(resolveMethods(ctx, link.product), link);
  const popups = preview ? null : await loadPopups(ctx.account.id, ctx.profile.salesPopups);
  const design = ctx.profile.design;
  const prefill =
    link.customerEmail || link.customerName
      ? { name: link.customerName ?? '', email: link.customerEmail ?? '' }
      : null;

  return (
    <CheckoutShell profile={ctx.profile} width={shellWidthFor(design)}>
      <CheckoutView
        profile={ctx.profile}
        product={link.product}
        storeName={storeName}
        supportEmail={ctx.notifications.supportEmail}
        trust={design === 'TRUST' ? null : <TrustBadges profile={ctx.profile} />}
        form={{
          productId: link.product.id,
          productName: link.title,
          currency: link.currency,
          priceCents: link.amountCents,
          methods,
          preview,
          fieldVisibility: asRecord(ctx.profile.fieldVisibility),
          customFields: readCustomFields(ctx.profile.customFields),
          requiresShipping: false,
          bump: null,
          prefill,
          couponPrefill: '',
          allowCoupons: false,
          guarantee: ctx.profile.guaranteeText
            ? { title: ctx.profile.guaranteeTitle, text: ctx.profile.guaranteeText, days: ctx.profile.guaranteeDays }
            : null,
        }}
      />
      {popups ? <SalesPopups items={popups.items} settings={popups.settings} /> : null}
      {preview ? null : <AdTracking account={ctx.account} name="checkout" id={randomUUID()} amountCents={link.amountCents} currency={link.currency} product={{ ...link.product, linkOnly: true }} />}
    </CheckoutShell>
  );
}
