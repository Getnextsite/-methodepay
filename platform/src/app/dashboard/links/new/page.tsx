import Link from 'next/link';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { loadMerchantContext } from '@/lib/gateway/context';
import { methodDefinition } from '@/lib/gateway/registry';
import { methodName } from '@/lib/labels';
import { SUPPORTED_CURRENCIES } from '@/lib/money';
import { storeCurrency } from '@/lib/customers';
import { Field, PageHeader, Section } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { createLinkAction } from '../actions';
import { PrefillFromSite } from './prefill';

export const metadata: Metadata = { title: 'New payment link' };
export const dynamic = 'force-dynamic';

export default async function NewLinkPage() {
  const { account } = await requireTenant();
  const [ctx, currency] = await Promise.all([loadMerchantContext(account.id), storeCurrency(account.id)]);
  const live = ctx.methods.filter((m) => m.enabled);
  const defaultExpiry = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <p className="mb-3 text-[13px]">
        <Link href="/dashboard/links" className="text-ink-400 hover:text-white">
          ← Payment links
        </Link>
      </p>
      <PageHeader title="New payment link" description="The customer sees the title and amount on your checkout and pays with the methods you allow." />

      <PrefillFromSite />
      <ActionForm action={createLinkAction} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Section title="Payment">
            <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
              <div className="sm:col-span-2">
                <Field label="Title" htmlFor="title" hint="What the customer is paying for, e.g. “Website redesign — deposit”.">
                  <input id="title" name="title" required maxLength={120} className="input" />
                </Field>
              </div>
              <Field label="Amount" htmlFor="amount">
                <input id="amount" name="amount" required inputMode="decimal" placeholder="250.00" className="input" />
              </Field>
              <Field label="Currency" htmlFor="currency">
                <select id="currency" name="currency" defaultValue={currency} className="input">
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Description" htmlFor="description" hint="Optional. Shown on the checkout.">
                  <textarea id="description" name="description" rows={3} maxLength={1000} className="input" />
                </Field>
              </div>
            </div>
          </Section>

          <Section title="Payment methods" description="Leave everything unticked to offer every method you have switched on.">
            {live.length === 0 ? (
              <p className="text-sm text-ink-400">
                No payment method is switched on yet.{' '}
                <Link href="/dashboard/methods" className="font-medium text-mint hover:underline">
                  Switch one on
                </Link>{' '}
                before sharing a link.
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {live.map((m) => (
                  <li key={m.key}>
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-ink-600 px-3 py-2.5 text-sm text-ink-200 transition-colors hover:border-ink-500 has-[:checked]:border-mint/60 has-[:checked]:bg-mint/5">
                      <input type="checkbox" name="methods" value={m.key} className="h-4 w-4 accent-[#0f3b33]" />
                      {m.label?.trim() || methodDefinition(m.key)?.defaultLabel || methodName(m.key)}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="For your records" description="Optional. Returned unchanged on the order and in webhooks.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Your reference" htmlFor="externalId" hint="An invoice or job number.">
                <input id="externalId" name="externalId" maxLength={120} className="input" />
              </Field>
              <Field label="Return URL" htmlFor="backUrl" hint="Public https:// page to send the customer to after paying.">
                <input id="backUrl" name="backUrl" type="url" placeholder="https://" maxLength={500} className="input" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Metadata (JSON)" htmlFor="metadata" hint={'An object, e.g. {"project": "redesign"}. Never put secrets or card data here.'}>
                  <textarea id="metadata" name="metadata" rows={3} maxLength={4000} spellCheck={false} className="input font-mono !text-[12.5px]" />
                </Field>
              </div>
            </div>
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Customer" description="Optional. Prefills the checkout.">
            <div className="space-y-4">
              <Field label="Name" htmlFor="customerName">
                <input id="customerName" name="customerName" maxLength={190} className="input" />
              </Field>
              <Field label="Email" htmlFor="customerEmail">
                <input id="customerEmail" name="customerEmail" type="email" maxLength={190} className="input" />
              </Field>
            </div>
          </Section>

          <Section title="Availability">
            <div className="space-y-4">
              <Field label="Expires on" htmlFor="expires" hint="Payable until the end of this day (UTC). Clear it for no expiry.">
                <input id="expires" name="expires" type="date" min={today} defaultValue={defaultExpiry} className="input" />
              </Field>
              <label className="flex items-start gap-2.5 text-sm text-ink-200">
                <input type="checkbox" name="singleUse" defaultChecked className="mt-0.5 h-4 w-4 accent-[#0f3b33]" />
                <span>
                  One payment only
                  <span className="block text-xs text-ink-400">The link closes once it is paid. Untick for a link many people can pay.</span>
                </span>
              </label>
              <Field label="Close after this many payments" htmlFor="maxUses" hint="Only for a link many people can pay. Blank for no limit.">
                <input id="maxUses" name="maxUses" type="number" min={1} max={999999} className="input" />
              </Field>
            </div>
          </Section>

          <SubmitButton className="w-full">Create payment link</SubmitButton>
        </div>
      </ActionForm>
    </>
  );
}
