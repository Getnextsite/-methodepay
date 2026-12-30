import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEMO_SECONDS, demoProduct, demoProfile, openDemo } from '@/lib/demo-link';
import { asRecord } from '@/lib/checkout/form-helpers';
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
  const { amountCents, photo: _photo, questions, design, ...rest } = link;
  const draft = { ...rest, design, amount: decimalString(amountCents, link.currency), questions: questions.map(({ label, type, required, options }) => ({ label, type, required, options })) };
  const profile = demoProfile(link);

  return (
    <CheckoutShell profile={profile} width={shellWidthFor(link.design)}>
      <DemoClock msLeft={msLeft} seconds={DEMO_SECONDS} pricing={`${env.siteUrl}/pricing`} draft={draft}>
        {msLeft > 0 ? (
          <CheckoutView
            profile={profile}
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
              fieldVisibility: asRecord(profile.fieldVisibility),
              customFields: link.questions,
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
