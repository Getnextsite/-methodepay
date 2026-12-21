import Link from 'next/link';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { formatMoney } from '@/lib/money';
import { listCustomers } from '@/lib/customers';
import { EmptyState, PageHeader, Section } from '@/components/ui';

export const metadata: Metadata = { title: 'Customers' };
export const dynamic = 'force-dynamic';

const PER_PAGE = 25;

function day(d: Date) {
  return d.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export default async function CustomersPage(props: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const searchParams = await props.searchParams;
  const { account } = await requireTenant();
  const query = (searchParams.q ?? '').trim().slice(0, 120);
  const page = Math.max(1, Number(searchParams.page ?? 1) || 1);
  const { rows, total, currency } = await listCustomers(account.id, { query, page, perPage: PER_PAGE });
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (p: number) => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (p > 1) params.set('page', String(p));
    const qs = params.toString();
    return `/dashboard/customers${qs ? `?${qs}` : ''}`;
  };

  return (
    <>
      <PageHeader
        title="Customers"
        description="Everyone who has checked out, grouped by email. Totals count paid orders in your main currency."
      />

      <form action="/dashboard/customers" className="mb-5 flex gap-2" role="search">
        <input name="q" defaultValue={query} placeholder="Name or email" aria-label="Search customers" className="input !w-72 !py-2 !text-[13px]" />
        <button type="submit" className="btn-ghost !py-2 !text-[13px]">
          Search
        </button>
        {query ? (
          <Link href="/dashboard/customers" className="btn-ghost !py-2 !text-[13px]">
            Clear
          </Link>
        ) : null}
      </form>

      <Section>
        {rows.length === 0 ? (
          <EmptyState
            title={query ? 'Nobody matches that' : 'No customers yet'}
            description={query ? 'Try another name or email.' : 'A customer appears here as soon as someone submits a checkout.'}
          />
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead className="border-b border-ink-600/70">
                <tr>
                  <th scope="col" className="table-head">Customer</th>
                  <th scope="col" className="table-head">Country</th>
                  <th scope="col" className="table-head text-right">Orders</th>
                  <th scope="col" className="table-head text-right">Paid</th>
                  <th scope="col" className="table-head">Customer since</th>
                  <th scope="col" className="table-head">Last order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-600/50">
                {rows.map((c) => (
                  <tr key={c.email} className="transition hover:bg-ink-900">
                    <td className="table-cell">
                      <Link href={`/dashboard/customers/${encodeURIComponent(c.email)}`} className="block font-medium text-white hover:underline">
                        {c.name}
                      </Link>
                      <span className="block text-xs text-ink-400">{c.email}</span>
                    </td>
                    <td className="table-cell text-ink-300">{c.country ?? '—'}</td>
                    <td className="table-cell text-right tabular-nums">
                      {c.orders}
                      {c.paidOrders !== c.orders ? <span className="block text-xs text-ink-400">{c.paidOrders} paid</span> : null}
                    </td>
                    <td className="table-cell text-right font-medium tabular-nums text-white">{formatMoney(c.paidCents, currency)}</td>
                    <td className="table-cell text-xs text-ink-400">{day(c.firstAt)}</td>
                    <td className="table-cell text-xs text-ink-400">{day(c.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {pages > 1 ? (
        <nav className="mt-5 flex items-center justify-between text-sm" aria-label="Pagination">
          <p className="text-ink-400">
            Page {page} of {pages} · {total} customer{total === 1 ? '' : 's'}
          </p>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link href={href(page - 1)} className="btn-ghost !py-2 !text-xs">
                Previous
              </Link>
            ) : null}
            {page < pages ? (
              <Link href={href(page + 1)} className="btn-ghost !py-2 !text-xs">
                Next
              </Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </>
  );
}
