import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { Banner, Field, PageHeader, Section } from '@/components/ui';
import { billingProvider } from '@/lib/billing';
import { PLANS, PLAN_PRICING } from '@/lib/entitlements';
import { formatMoney } from '@/lib/money';
import { planPaymentWays } from '@/lib/plan-store';
import { requireTenant } from '@/lib/tenancy';
import { readPlanChoice } from '../../../(auth)/signup/plan-choice';
import { payForPlanAction } from './actions';

export const metadata: Metadata = { title: 'Pay for your plan' };

const STEPS = [
  'Place the order. You get an order number and a ready-made message.',
  'Send the message on WhatsApp. We reply with how to pay.',
  'We confirm your payment, and your plan starts.',
];

export default async function PlanCheckoutPage(props: { searchParams: Promise<{ plan?: string; interval?: string }> }) {
  const searchParams = await props.searchParams;
  const { account, role } = await requireTenant();
  const choice = readPlanChoice(searchParams.plan ?? null, searchParams.interval ?? null);
  if (!choice || billingProvider() !== 'store') redirect('/dashboard/billing');

  const { tier, interval } = choice;
  const plan = PLANS[tier];
  const price = PLAN_PRICING[tier][interval];
  const ways = await planPaymentWays(price);
  const other = interval === 'year' ? 'month' : 'year';

  return (
    <>
      <PageHeader title="Pay for your plan" description={`For your store ${account.name}.`} />
      {role !== 'OWNER' ? <Banner>Only an owner can buy a plan.</Banner> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_1.15fr]">
        <Section title="Your order">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-base font-semibold text-white">MethodePay {plan.label}</p>
            <p className="text-2xl font-semibold tabular-nums text-white">{formatMoney(price, 'USD')}</p>
          </div>
          <p className="mt-1 text-sm text-ink-300">For 1 {interval}. One payment, it does not renew by itself.</p>
          <ul className="mt-5 list-disc space-y-1.5 pl-5 text-sm text-ink-200">
            <li>{plan.products === -1 ? 'Unlimited products' : `${plan.products} products`}</li>
            <li>{plan.methods.length} payment methods</li>
            <li>
              {plan.designs.length} checkout designs{plan.fullEditor ? ' and the full editor' : ''}
            </li>
            {plan.apiAccess ? <li>API and webhooks</li> : null}
            {plan.customDomain ? <li>Your own checkout address</li> : null}
            <li>Support: {plan.supportSla}</li>
          </ul>
          <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <Link href={`/dashboard/billing/checkout?plan=${tier.toLowerCase()}&interval=${other}`} className="text-mint hover:underline">
              Pay for 1 {other} instead, {formatMoney(PLAN_PRICING[tier][other], 'USD')}
            </Link>
            <Link href="/dashboard/billing" className="text-mint hover:underline">
              Change plan
            </Link>
          </p>
        </Section>

        {role === 'OWNER' ? (
          <div className="space-y-6">
            {ways.whatsapp ? (
              <Section title="Pay on WhatsApp">
                <ol className="mb-5 list-decimal space-y-1.5 pl-5 text-sm text-ink-200">
                  {STEPS.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                <ActionForm action={payForPlanAction}>
                  <input type="hidden" name="tier" value={tier} />
                  <input type="hidden" name="interval" value={interval} />
                  <Field label="Your WhatsApp number" htmlFor="phone" hint="Optional. It helps us match your message to this order.">
                    <input id="phone" name="phone" type="tel" autoComplete="tel" maxLength={24} placeholder="+212600000000" className="input" />
                  </Field>
                  <SubmitButton className="w-full">Place the order, {formatMoney(price, 'USD')}</SubmitButton>
                </ActionForm>
              </Section>
            ) : null}
            {ways.others.length ? (
              <Section title={ways.whatsapp ? 'Pay another way' : 'Pay'}>
                <p className="mb-4 text-sm text-ink-300">
                  {ways.others.slice(0, 4).join(', ')}
                  {ways.others.length > 4 ? ` and ${ways.others.length - 4} more` : ''}.
                </p>
                <ActionForm action={payForPlanAction}>
                  <input type="hidden" name="tier" value={tier} />
                  <input type="hidden" name="interval" value={interval} />
                  <input type="hidden" name="way" value="other" />
                  <SubmitButton variant={ways.whatsapp ? 'ghost' : 'primary'}>See all payment methods</SubmitButton>
                </ActionForm>
              </Section>
            ) : null}
            {!ways.whatsapp && !ways.others.length ? <Banner tone="warn">Plans cannot be paid for right now. Please try again later.</Banner> : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
