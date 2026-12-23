import type { Metadata } from 'next';
import { revalidatePath } from 'next/cache';
import { requireTenant, assertRole, ForbiddenError } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { hasAds, parseAdForm, readAdSettings } from '@/lib/ads/settings';
import { Field, PageHeader, Section } from '@/components/ui';
import { ActionForm, SubmitButton, type ActionState } from '@/components/action-form';

export const metadata: Metadata = { title: 'Ad tracking' };

async function saveTrackingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  'use server';
  const { settings, error } = parseAdForm({
    metaId: formData.get('metaId'),
    tiktokId: formData.get('tiktokId'),
    gaId: formData.get('gaId'),
    googleAds: formData.get('googleAds'),
    askConsent: formData.get('askConsent') === 'on',
  });
  if (error) return { error: `${error} Nothing was saved.` };
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');
    await prisma.storeTracking.upsert({
      where: { accountId: tenant.account.id },
      create: { accountId: tenant.account.id, settings },
      update: { settings },
    });
  } catch (e) {
    if (e instanceof ForbiddenError) return { error: e.message };
    throw e;
  }
  revalidatePath('/dashboard/tracking');
  return { message: hasAds(settings) ? 'Saved. Your checkout reports to these accounts from now on.' : 'Saved. Ad tracking is off.' };
}

const EVENTS = [
  { when: 'A buyer opens your checkout', meta: 'InitiateCheckout', google: 'begin_checkout' },
  { when: 'They place the order', meta: 'AddPaymentInfo', google: 'add_payment_info' },
  { when: 'They see their payment confirmed', meta: 'Purchase', google: 'purchase' },
];

export default async function TrackingPage() {
  const { account } = await requireTenant();
  const row = await prisma.storeTracking.findUnique({ where: { accountId: account.id } });
  const settings = readAdSettings(row?.settings);

  return (
    <>
      <PageHeader title="Ad tracking" description="See which ads bring you sales. Paste the ID from each place you advertise and leave the rest empty." />
      <div className="space-y-6">
        <ActionForm action={saveTrackingAction} className="space-y-6">
          <Section title="Your ad accounts" description="These IDs are public, not passwords. Never paste an access token here.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Facebook and Instagram pixel ID" htmlFor="metaId" hint="Meta Events Manager, Data sources, your pixel, Settings.">
                <input id="metaId" name="metaId" defaultValue={settings.metaId} placeholder="1234567890123456" inputMode="numeric" className="input" />
              </Field>
              <Field label="TikTok pixel ID" htmlFor="tiktokId" hint="TikTok Ads Manager, Tools, Events, Web events.">
                <input id="tiktokId" name="tiktokId" defaultValue={settings.tiktokId} placeholder="C4ABCDEF1234567890GH" className="input" />
              </Field>
              <Field label="Google Ads conversion" htmlFor="googleAds" hint="Goals, Conversions, your Purchase action, Tag setup. Conversion ID, a slash, then the label.">
                <input id="googleAds" name="googleAds" defaultValue={settings.googleAds} placeholder="AW-123456789/AbC-D_efG12" className="input" />
              </Field>
              <Field label="Google Analytics ID" htmlFor="gaId" hint="Analytics, Admin, Data streams, your website, Measurement ID.">
                <input id="gaId" name="gaId" defaultValue={settings.gaId} placeholder="G-ABC123DEF4" className="input" />
              </Field>
            </div>
          </Section>

          <Section title="Privacy" description="Buyers' names, emails, phones and payment details are never sent to an ad network.">
            <label className="flex items-start gap-2.5 text-sm text-ink-100">
              <input type="checkbox" name="askConsent" defaultChecked={settings.askConsent} className="mt-0.5" />
              <span>
                Ask buyers before tracking them
                <span className="mt-0.5 block text-xs text-ink-400">Keep this on if you sell to the EU or the UK, where the law requires it. Buyers who say no are not counted.</span>
              </span>
            </label>
          </Section>

          <SubmitButton>Save ad tracking</SubmitButton>
        </ActionForm>

        <Section title="What gets counted" description="Each order and each sale is sent once, with its amount and currency.">
          <ul className="divide-y divide-ink-600/70 text-sm">
            {EVENTS.map((e) => (
              <li key={e.meta} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                <span className="text-ink-100">{e.when}</span>
                <span className="text-xs text-ink-400">
                  {e.meta} · Google: {e.google}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-ink-400">
            A sale is counted when the buyer opens their order page within 7 days of paying. If you confirm bank transfers or crypto by hand, buyers who
            never come back are missing from your ad reports. Your Reports page always has the full number.
          </p>
        </Section>
      </div>
    </>
  );
}
