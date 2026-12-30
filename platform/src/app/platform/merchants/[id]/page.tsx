import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { Banner, Field, PageHeader, Section, StatTile } from '@/components/ui';
import { PLANS } from '@/lib/entitlements';
import { merchantDetail } from '@/lib/merchants';
import { requirePlatformAdmin } from '@/lib/platform';
import { setMerchantPlanAction, setMerchantSuspendedAction } from '../../actions';
import { PlanOrders, StateBadge, dayOf, moneyList } from '../../parts';

export const dynamic = 'force-dynamic';

export default async function MerchantPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  await requirePlatformAdmin();
  const m = await merchantDetail(id);
  if (!m) notFound();
  const { account, owner } = m;
  const ends = account.planTier === 'FREE' ? account.trialEndsAt : account.subscription?.currentPeriodEnd;
  const paid = m.sales.reduce((s, x) => s + x.count, 0);
  const facts: [string, React.ReactNode][] = [
    ['Owner', owner ? `${owner.name ?? 'No name'}` : 'None'],
    ['Email', owner ? <a key="e" href={`mailto:${owner.email}`} className="break-all text-mint hover:underline">{owner.email}</a> : 'None'],
    ['Last signed in', dayOf(owner?.lastLoginAt) || 'Not since signing up'],
    ['Joined', dayOf(account.createdAt)],
    ['Store address', account.slug],
    ['Team', `${account._count.memberships} ${account._count.memberships === 1 ? 'person' : 'people'}`],
    ['Payment methods switched on', String(m.methods)],
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/platform/merchants" className="mb-3 inline-block text-sm text-ink-300 hover:text-white">
          All merchants
        </Link>
        <PageHeader title={account.name} action={<StateBadge state={m.state} />} />
      </div>
      {m.sellsPlans ? <Banner>This is your own store that sells the plans. It cannot be suspended or moved to another plan here.</Banner> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Plan" value={account.planTier === 'FREE' ? 'None' : PLANS[account.planTier].label} hint={ends ? `${account.planTier === 'FREE' ? 'Free until' : 'Until'} ${dayOf(ends)}` : undefined} />
        <StatTile label="Their sales" value={moneyList(m.sales) || 'None yet'} hint={`${paid} paid order${paid === 1 ? '' : 's'}, all time`} />
        <StatTile label="Products" value={String(account._count.products)} />
        <StatTile label="Payment links" value={String(account._count.paymentLinks)} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_1fr]">
        <Section title="Details">
          <dl className="space-y-2.5 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-6">
                <dt className="shrink-0 text-ink-400">{k}</dt>
                <dd className="min-w-0 break-words text-right text-white">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>

        {m.sellsPlans ? null : (
          <div className="space-y-6">
            <Section title="Change the plan" description="For a payment you took elsewhere, or a gift. No payment is recorded.">
              <ActionForm action={setMerchantPlanAction}>
                <input type="hidden" name="id" value={account.id} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Plan" htmlFor="tier">
                    <select id="tier" name="tier" defaultValue={account.planTier === 'FREE' ? 'STARTER' : account.planTier} className="input">
                      {(['STARTER', 'PROFESSIONAL', 'AGENCY'] as const).map((t) => (
                        <option key={t} value={t}>
                          {PLANS[t].label}
                        </option>
                      ))}
                      <option value="FREE">No plan (preview only)</option>
                    </select>
                  </Field>
                  <Field label="Until the end of" htmlFor="until" hint="Not needed for “No plan”.">
                    <input id="until" name="until" type="date" defaultValue={account.planTier === 'FREE' ? '' : dayOf(ends)} className="input" />
                  </Field>
                </div>
                <Field label="Why?" htmlFor="plan-reason">
                  <input id="plan-reason" name="reason" required maxLength={300} className="input" />
                </Field>
                <SubmitButton confirm={`Change the plan of ${account.name}?`}>Save plan</SubmitButton>
              </ActionForm>
            </Section>

            <Section
              title={account.suspendedAt ? 'Restore this store' : 'Suspend this store'}
              description={account.suspendedAt ? `Suspended since ${dayOf(account.suspendedAt)}. Restoring opens its checkout and dashboard again.` : 'Its checkout closes and the team cannot open the dashboard. Nothing is deleted. The merchant is not emailed, so tell them yourself.'}
            >
              <ActionForm action={setMerchantSuspendedAction}>
                <input type="hidden" name="id" value={account.id} />
                <input type="hidden" name="suspend" value={account.suspendedAt ? '0' : '1'} />
                <Field label="Why?" htmlFor="suspend-reason">
                  <input key={String(Boolean(account.suspendedAt))} id="suspend-reason" name="reason" required={!account.suspendedAt} maxLength={300} className="input" />
                </Field>
                <SubmitButton variant={account.suspendedAt ? 'primary' : 'danger'} confirm={account.suspendedAt ? `Restore ${account.name}?` : `Suspend ${account.name}? Its buyers will not be able to pay.`}>
                  {account.suspendedAt ? 'Restore store' : 'Suspend store'}
                </SubmitButton>
              </ActionForm>
            </Section>
          </div>
        )}
      </div>

      {m.sellsPlans ? null : (
        <Section title="Plan orders">{m.planOrders.length ? <PlanOrders orders={m.planOrders} showStore={false} /> : <p className="text-sm text-ink-300">None yet.</p>}</Section>
      )}
      <Section title="Changes made from admin">
        {m.history.length ? (
          <ul className="divide-y divide-ink-600">
            {m.history.map((h) => (
              <li key={h.id} className="py-3 text-sm first:pt-0 last:pb-0">
                <p className="break-words text-white">{h.note}</p>
                <p className="mt-0.5 text-xs text-ink-400">
                  {h.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC, {h.actor}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-300">None.</p>
        )}
      </Section>
    </div>
  );
}
