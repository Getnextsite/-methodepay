import Link from 'next/link';
import { Banner, EmptyState, PageHeader, Section, StatTile } from '@/components/ui';
import { billingProvider } from '@/lib/billing';
import { PLANS } from '@/lib/entitlements';
import { listMerchants, listPlanOrders, merchantOverview } from '@/lib/merchants';
import { requirePlatformAdmin } from '@/lib/platform';
import { PlanOrders, StateBadge, dayOf, moneyList } from './parts';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  await requirePlatformAdmin();
  const [o, waiting, newest] = await Promise.all([merchantOverview(), listPlanOrders({ open: true, take: 5 }), listMerchants({ query: '', filter: 'all', page: 1, perPage: 5 })]);
  const paidCount = o.paid.reduce((s, p) => s + p.count, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Your merchants" description="Who uses MethodePay, what they pay you, and what needs you today." />
      {billingProvider() !== 'store' ? <Banner tone="warn">Plans are not sold through your own store here, so plan payments do not show. Set PLAN_STORE_SLUG on the server to the store that sells them.</Banner> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Merchants" value={String(o.total)} hint={`${o.joined} joined in 30 days`} />
        <StatTile label="On a plan" value={String(o.onPlan)} hint={o.suspended ? `${o.suspended} suspended` : undefined} tone="good" />
        <StatTile label="Plan payments, 30 days" value={moneyList(o.paid) || 'None yet'} hint={paidCount ? `${paidCount} payment${paidCount === 1 ? '' : 's'}` : undefined} />
        <StatTile label="Waiting for you" value={String(o.waiting)} hint="Plan orders to approve" tone={o.waiting ? 'warn' : 'default'} />
      </div>

      <Section title="Plan orders to approve" description="Turn a plan on only after you see the money in your own account.">
        {waiting.length ? <PlanOrders orders={waiting} /> : <EmptyState title="Nothing to approve" description="When a merchant orders a plan, it shows here." />}
        {o.waiting > waiting.length ? (
          <Link href="/platform/payments" className="mt-5 inline-block text-sm text-mint hover:underline">
            See all {o.waiting}
          </Link>
        ) : null}
      </Section>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title="Newest merchants">
          {newest.rows.length ? (
            <ul className="divide-y divide-ink-600">
              {newest.rows.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="min-w-0 text-sm">
                    <Link href={`/platform/merchants/${m.id}`} className="block truncate font-medium text-white hover:underline">
                      {m.name}
                    </Link>
                    <span className="text-xs text-ink-400">Joined {dayOf(m.createdAt)}</span>
                  </span>
                  <StateBadge state={m.state} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-300">None yet.</p>
          )}
        </Section>
        <Section title="Plans ending within 7 days" description="Each merchant is emailed before the end.">
          {o.ending.length ? (
            <ul className="divide-y divide-ink-600">
              {o.ending.map((e) => (
                <li key={e.account.id} className="flex items-center justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0">
                  <Link href={`/platform/merchants/${e.account.id}`} className="min-w-0 truncate font-medium text-white hover:underline">
                    {e.account.name}
                  </Link>
                  <span className="shrink-0 text-xs tabular-nums text-ink-300">
                    {PLANS[e.tier].label}, {dayOf(e.currentPeriodEnd)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-300">None.</p>
          )}
        </Section>
      </div>
    </div>
  );
}
