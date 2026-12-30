import Link from 'next/link';
import { EmptyState, PageHeader, Section } from '@/components/ui';
import { formatMoney } from '@/lib/money';
import { platformStores, requirePlatformAdmin } from '@/lib/platform';

export const dynamic = 'force-dynamic';

const PER_PAGE = 50;
const HEADINGS = ['Store', 'Finds payments', 'Addresses', 'Paid by crypto, 30 days', 'To check', 'Last payment found'];

export default async function PlatformStoresPage(props: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const searchParams = await props.searchParams;
  await requirePlatformAdmin();
  const query = (searchParams.q ?? '').trim().slice(0, 120);
  const page = Math.max(1, Math.floor(Number(searchParams.page ?? 1)) || 1);
  const { rows, total } = await platformStores({ query, page, perPage: PER_PAGE });
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (p: number) => `/platform/stores?${new URLSearchParams({ ...(query ? { q: query } : {}), page: String(p) })}`;

  return (
    <div className="space-y-6">
      <PageHeader title="Crypto by store" description="Crypto activity per store, newest store first. Buyers’ details stay with the store." />
      <Section>
        <form role="search" className="mb-5 flex gap-2">
          <input name="q" defaultValue={query} placeholder="Store name" aria-label="Find a store" className="input max-w-xs" />
          <button type="submit" className="btn-ghost">
            Search
          </button>
        </form>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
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
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 pr-4">
                      <span className="block font-medium text-white">
                        {r.name}
                        {r.suspended ? ' (suspended)' : ''}
                      </span>
                      <span className="block text-xs text-ink-400">
                        {r.slug} · {r.plan.toLowerCase()} · since {r.createdAt.toISOString().slice(0, 10)}
                      </span>
                    </td>
                    <td className="py-3 pr-4">{r.watching ? <span className="text-mint">On</span> : <span className="text-ink-400">Off</span>}</td>
                    <td className="py-3 pr-4 tabular-nums">{r.addresses}</td>
                    <td className="py-3 pr-4 tabular-nums">
                      {r.paid}
                      {r.value.map((v) => (
                        <span key={v.currency} className="block text-xs text-ink-400">
                          {formatMoney(v.cents, v.currency)}
                        </span>
                      ))}
                    </td>
                    <td className={`py-3 pr-4 tabular-nums ${r.toCheck ? 'text-amber-200' : ''}`}>{r.toCheck}</td>
                    <td className="py-3 pr-4 text-xs text-ink-300">{r.lastFound ? `${r.lastFound.toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'None yet'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No stores" description={query ? 'No store has that name.' : 'Stores appear here when merchants sign up.'} />
        )}
        {pages > 1 ? (
          <p className="mt-5 flex items-center gap-4 text-sm text-ink-300">
            {page > 1 ? (
              <Link href={href(page - 1)} className="hover:text-white">
                Previous
              </Link>
            ) : null}
            Page {page} of {pages}
            {page < pages ? (
              <Link href={href(page + 1)} className="hover:text-white">
                Next
              </Link>
            ) : null}
          </p>
        ) : null}
      </Section>
    </div>
  );
}
