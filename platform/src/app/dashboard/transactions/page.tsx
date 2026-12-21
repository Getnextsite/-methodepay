import Link from 'next/link';
import type { Metadata } from 'next';
import type { Prisma } from '@prisma/client';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { prettyMethod } from '@/lib/notifier';
import { storeCurrency } from '@/lib/customers';
import { EmptyState, PageHeader, Section, StatTile } from '@/components/ui';

export const metadata: Metadata = { title: 'Transactions' };
export const dynamic = 'force-dynamic';

const PER_PAGE = 25;
const TYPES = [
  { id: '', label: 'All' },
  { id: 'paid', label: 'Payments' },
  { id: 'refunded', label: 'Refunds' },
] as const;

const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

type Search = { type?: string; method?: string; from?: string; to?: string; page?: string };

export default async function TransactionsPage(props: { searchParams: Promise<Search> }) {
  const searchParams = await props.searchParams;
  const { account } = await requireTenant();
  const type = TYPES.find((t) => t.id === searchParams.type)?.id ?? '';
  const from = isDay(searchParams.from);
  const to = isDay(searchParams.to);
  const page = Math.max(1, Number(searchParams.page ?? 1) || 1);

  const methods = await prisma.order.findMany({
    where: { accountId: account.id, status: { in: ['PAID', 'REFUNDED'] }, paymentMethod: { not: null } },
    select: { paymentMethod: true },
    distinct: ['paymentMethod'],
  });
  const methodKeys = methods.map((m) => m.paymentMethod!).sort();
  const method = methodKeys.includes(searchParams.method ?? '') ? searchParams.method : undefined;

  const where: Prisma.OrderEventWhereInput = {
    type: type ? type : { in: ['paid', 'refunded'] },
    order: { accountId: account.id, ...(method ? { paymentMethod: method } : {}) },
    ...(from || to
      ? { createdAt: { ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to ? { lt: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000) } : {}) } }
      : {}),
  };

  const currency = await storeCurrency(account.id);
  const [events, total, sums] = await Promise.all([
    prisma.orderEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: PER_PAGE,
      skip: (page - 1) * PER_PAGE,
      include: { order: { select: { id: true, ref: true, buyerName: true, buyerEmail: true, amountCents: true, currency: true, paymentMethod: true, txid: true, paymentReference: true } } },
    }),
    prisma.orderEvent.count({ where }),
    prisma.orderEvent.findMany({
      where: { ...where, order: { ...(where.order as Prisma.OrderWhereInput), currency } },
      select: { type: true, orderId: true, order: { select: { amountCents: true } } },
    }),
  ]);

  // An order is counted once per direction, however many times it was logged.
  const seen = new Set<string>();
  let paidCents = 0;
  let paidCount = 0;
  let refundCents = 0;
  let refundCount = 0;
  for (const e of sums) {
    const key = `${e.type}:${e.orderId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (e.type === 'paid') {
      paidCents += e.order.amountCents;
      paidCount += 1;
    } else {
      refundCents += e.order.amountCents;
      refundCount += 1;
    }
  }

  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (over: Partial<Search>) => {
    const merged: Search = { type: type || undefined, method, from, to, ...over };
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return `/dashboard/transactions${qs ? `?${qs}` : ''}`;
  };
  const filtered = Boolean(type || method || from || to);

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Money that actually moved: every confirmed payment and refund, when it happened. Orders that were never paid are not listed here."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile label="Payments" value={formatMoney(paidCents, currency)} hint={`${paidCount} transaction${paidCount === 1 ? '' : 's'}`} tone="good" />
        <StatTile label="Refunds" value={formatMoney(refundCents, currency)} hint={`${refundCount} refund${refundCount === 1 ? '' : 's'}`} tone={refundCount ? 'warn' : 'default'} />
        <StatTile label="Net" value={formatMoney(paidCents - refundCents, currency)} hint={filtered ? 'For these filters' : 'All time'} />
        <StatTile label="Refund rate" value={paidCount ? `${((refundCount / paidCount) * 100).toFixed(1)}%` : '—'} hint="Refunds per payment" />
      </div>

      <form action="/dashboard/transactions" className="card mb-5 flex flex-wrap items-end gap-3 p-4">
        <label className="text-[13px]">
          <span className="label">Type</span>
          <select name="type" defaultValue={type} className="input !w-36 !py-2 !text-[13px]">
            {TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[13px]">
          <span className="label">Method</span>
          <select name="method" defaultValue={method ?? ''} className="input !w-48 !py-2 !text-[13px]">
            <option value="">All methods</option>
            {methodKeys.map((k) => (
              <option key={k} value={k}>
                {prettyMethod(k)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[13px]">
          <span className="label">From</span>
          <input type="date" name="from" defaultValue={from} className="input !w-40 !py-2 !text-[13px]" />
        </label>
        <label className="text-[13px]">
          <span className="label">To</span>
          <input type="date" name="to" defaultValue={to} className="input !w-40 !py-2 !text-[13px]" />
        </label>
        <button type="submit" className="btn-primary !py-2 !text-[13px]">
          Apply
        </button>
        {filtered ? (
          <Link href="/dashboard/transactions" className="btn-ghost !py-2 !text-[13px]">
            Clear
          </Link>
        ) : null}
      </form>

      <Section>
        {events.length === 0 ? (
          <EmptyState
            title={filtered ? 'Nothing matches these filters' : 'No transactions yet'}
            description={filtered ? 'Widen the dates or clear the filters.' : 'A transaction is recorded the moment an order is confirmed as paid, or refunded.'}
          />
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full min-w-[780px]">
              <thead className="border-b border-ink-600/70">
                <tr>
                  <th scope="col" className="table-head">When</th>
                  <th scope="col" className="table-head">Type</th>
                  <th scope="col" className="table-head">Order</th>
                  <th scope="col" className="table-head">Customer</th>
                  <th scope="col" className="table-head">Method</th>
                  <th scope="col" className="table-head">Reference</th>
                  <th scope="col" className="table-head text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-600/50">
                {events.map((e) => {
                  const refund = e.type === 'refunded';
                  return (
                    <tr key={e.id} className="transition hover:bg-ink-900">
                      <td className="table-cell text-xs text-ink-400">{e.createdAt.toISOString().slice(0, 16).replace('T', ' ')}</td>
                      <td className="table-cell">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${
                            refund ? 'border-amber-400/40 bg-amber-400/10 text-amber-200' : 'border-mint/40 bg-mint/10 text-mint'
                          }`}
                        >
                          {refund ? 'Refund' : 'Payment'}
                        </span>
                      </td>
                      <td className="table-cell">
                        <Link href={`/dashboard/orders/${e.order.id}`} className="font-medium text-white hover:underline">
                          {e.order.ref}
                        </Link>
                      </td>
                      <td className="table-cell">
                        <Link href={`/dashboard/customers/${encodeURIComponent(e.order.buyerEmail.toLowerCase())}`} className="block text-ink-100 hover:underline">
                          {e.order.buyerName}
                        </Link>
                        <span className="block text-xs text-ink-400">{e.order.buyerEmail}</span>
                      </td>
                      <td className="table-cell text-xs text-ink-300">{e.order.paymentMethod ? prettyMethod(e.order.paymentMethod) : '—'}</td>
                      <td className="table-cell max-w-[180px] truncate font-mono text-xs text-ink-400" title={e.order.txid ?? e.order.paymentReference ?? undefined}>
                        {e.order.txid ?? e.order.paymentReference ?? '—'}
                      </td>
                      <td className={`table-cell text-right font-medium tabular-nums ${refund ? 'text-amber-300' : 'text-white'}`}>
                        {refund ? '−' : ''}
                        {formatMoney(e.order.amountCents, e.order.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {pages > 1 ? (
        <nav className="mt-5 flex items-center justify-between text-sm" aria-label="Pagination">
          <p className="text-ink-400">
            Page {page} of {pages} · {total} transaction{total === 1 ? '' : 's'}
          </p>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link href={href({ page: String(page - 1) })} className="btn-ghost !py-2 !text-xs">
                Previous
              </Link>
            ) : null}
            {page < pages ? (
              <Link href={href({ page: String(page + 1) })} className="btn-ghost !py-2 !text-xs">
                Next
              </Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </>
  );
}
