import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEMO_PROFILE, demoProduct, openDemo } from '@/lib/demo-link';
import { env } from '@/lib/env';
import { decimalString } from '@/lib/money';
import { allowedOnLink } from '@/lib/payment-links';
import { previewMethods } from '@/lib/receiving';
import { CheckoutView, shellWidthFor } from '@/components/checkout/designs';
import { CheckoutShell } from '@/components/checkout/shell';
import { DemoClock } from './demo-clock';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Demo payment link', robots: { index: false, follow: false } };

export default async function DemoLinkPage(props: { params: Promise<{ token: string }> }) {
  const demo = openDemo((await props.params).token);
  if (!demo) notFound();
  const { link, msLeft } = demo;
  const draft = { title: link.title, amount: decimalString(link.amountCents, link.currency), currency: link.currency, method: 'any', methods: link.methods };
  const keep = `${env.appUrl}/signup?from=link#link=${encodeURIComponent(JSON.stringify(draft))}`;

  return (
    <CheckoutShell profile={DEMO_PROFILE} width={shellWidthFor('CLASSIC')}>
      <DemoClock msLeft={msLeft} keep={keep}>
        {msLeft > 0 ? (
          <CheckoutView
            profile={DEMO_PROFILE}
            product={demoProduct(link)}
            storeName="Your store"
            supportEmail=""
            trust={null}
            form={{
              productId: 'demo',
              productName: link.title,
              currency: link.currency,
              priceCents: link.amountCents,
              methods: allowedOnLink(previewMethods(), link),
              preview: 'demo',
              fieldVisibility: {},
              customFields: [],
              requiresShipping: false,
              bump: null,
              prefill: null,
              couponPrefill: '',
              allowCoupons: false,
              guarantee: null,
            }}
          />
        ) : null}
      </DemoClock>
    </CheckoutShell>
  );
}
