import Link from 'next/link';
import { EmptyState, PageHeader, Section } from '@/components/ui';
import { PLANS } from '@/lib/entitlements';
import { MERCHANT_FILTERS, listMerchants, type MerchantFilter } from '@/lib/merchants';
import { requirePlatformAdmin } from '@/lib/platform';
import { StateBadge, dayOf, moneyList } from '../parts';

export const dynamic = 'force-dynamic';

const PER_PAGE = 50;
const LABELS: Record<MerchantFilter, string> = { all: 'All', plan: 'On a plan', none: 'No plan', suspended: 'Suspended' };
const HEADINGS = ['Store', 'Status', 'Plan', 'Products and links', 'Sales, 30 days', 'Joined'];

export default async function MerchantsPage(props: { searchParams: Promise<{ q?: string; show?: string; page?: string }> }) {
  const searchParams = await props.searchParams;
  await requirePlatformAdmin();
  const query = String(searchParams.q ?? '').trim().slice(0, 120);
  const filter = MERCHANT_FILTERS.find((f) => f === searchParams.show) ?? 'all';
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(searchParams.page ?? 1)) || 1));
  const { rows, total } = await listMerchants({ query, filter, page, perPage: PER_PAGE });
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (show: MerchantFilter, p = 1) => `/platform/merchants?${new URLSearchParams({ ...(query ? { q: query } : {}), ...(show === 'all' ? {} : { show }), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <div className="space-y-6">
      <PageHeader title="Merchants" description="Every store, newest first. Open one to change its plan or suspend it. Their buyers’ details stay with them." />
      <Section>
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <form role="search" className="flex min-w-0 flex-1 gap-2">
            {filter === 'all' ? null : <input type="hidden" name="show" value={filter} />}
            <input name="q" defaultValue={query} placeholder="Store name or owner’s email" aria-label="Find a merchant" className="input max-w-xs" />
            <button type="submit" className="btn-ghost">
              Search
            </button>
          </form>
          <nav aria-label="Show" className="flex flex-wrap gap-1">
            {MERCHANT_FILTERS.map((f) => (
              <Link key={f} href={href(f)} aria-current={f === filter ? 'page' : undefined} className={`rounded-lg px-2.5 py-1.5 text-sm ${f === filter ? 'bg-ink-700 font-medium text-white' : 'text-ink-300 hover:bg-ink-850 hover:text-white'}`}>
                {LABELS[f]}
              </Link>
            ))}
          </nav>
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="text-xs text-ink-400">
                <tr>
                  {HEADINGS.map((h) => (
                    <th key={h} scope="col" className="pb-2 pr-4 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-600">
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td className="max-w-[18rem] py-3 pr-4">
                      <Link href={`/platform/merchants/${m.id}`} className="block truncate font-medium text-white hover:underline">
                        {m.name}
                      </Link>
                      <span className="block truncate text-xs text-ink-400">{m.email || 'No owner'}</span>
                    </td>
                    <td className="py-3 pr-4">
                      <StateBadge state={m.state} />
                    </td>
                    <td className="py-3 pr-4">
                      {m.plan === 'FREE' ? 'None' : PLANS[m.plan].label}
                      {m.ends ? <span className="block text-xs text-ink-400">{m.plan === 'FREE' ? 'Free until' : 'Until'} {dayOf(m.ends)}</span> : null}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">
                      {m.products} and {m.links}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">{moneyList(m.sales) || 'None'}</td>
                    <td className="whitespace-nowrap py-3 pr-4 text-xs tabular-nums text-ink-300">{dayOf(m.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No merchants here" description={query ? 'No store or owner matches that.' : 'Stores show here when merchants sign up.'} />
        )}
        {pages > 1 ? (
          <p className="mt-5 flex items-center gap-4 text-sm text-ink-300">
            {page > 1 ? <Link href={href(filter, page - 1)} className="hover:text-white">Previous</Link> : null}
            Page {page} of {pages}
            {page < pages ? <Link href={href(filter, page + 1)} className="hover:text-white">Next</Link> : null}
          </p>
        ) : null}
      </Section>
    </div>
  );
}
