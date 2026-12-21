import Link from 'next/link';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { coinInfo } from '@/lib/crypto-catalog';
import { parseChainVerify } from '@/lib/chain/settings';
import { paymentsToCheck } from '@/lib/orbit/engine';
import { workerState } from '@/lib/orbit/health';
import { CRYPTO_FILTERS, cryptoSummary, listCryptoPayments, ordersToMatch, type CryptoRow } from '@/lib/orbit/payments';
import { Banner, EmptyState, PageHeader, Section, StatTile } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { assignPaymentAction, dismissPaymentAction } from './actions';

export const metadata: Metadata = { title: 'Crypto payments' };
export const dynamic = 'force-dynamic';

const PER_PAGE = 20;
const TONES = {
  good: 'border-mint/40 bg-mint/10 text-mint',
  warn: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  idle: 'border-ink-500 bg-ink-700/60 text-ink-200',
};
const utc = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ');
const short = (s: string) => (s.length > 18 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s);

function Coin({ symbol }: { symbol: string }) {
  const info = coinInfo(symbol);
  return (
    <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold text-[#fff]" style={{ background: info?.color ?? '#64748b' }}>
      {info?.glyph ?? symbol.slice(0, 1)}
    </span>
  );
}

function Received({ row }: { row: CryptoRow }) {
  if (!row.crypto) return <span className="text-xs text-ink-400">Not recorded</span>;
  return (
    <span className="flex items-center gap-2.5">
      <Coin symbol={row.crypto.coin} />
      <span>
        <span className={`block tabular-nums ${row.crypto.expected ? 'text-ink-300' : 'font-medium text-white'}`}>
          {row.crypto.amount} {row.crypto.coin}
        </span>
        <span className="block text-xs text-ink-400">
          {row.crypto.networkName}
          {row.crypto.expected ? ' · asked for' : ''}
        </span>
      </span>
    </span>
  );
}

export default async function CryptoPaymentsPage(
  props: { searchParams: Promise<{ show?: string; q?: string; page?: string }> }
) {
  const searchParams = await props.searchParams;
  const { account, role } = await requireTenant();
  const canEdit = role === 'OWNER' || role === 'ADMIN';
  const filter = CRYPTO_FILTERS.find((f) => f.id === searchParams.show)?.id ?? '';
  const query = (searchParams.q ?? '').trim().slice(0, 120);
  const page = Math.max(1, Math.floor(Number(searchParams.page ?? 1)) || 1);

  const [summary, { rows, total }, toCheck, settings, addresses] = await Promise.all([
    cryptoSummary(account.id),
    listCryptoPayments(account.id, { filter, query, page, perPage: PER_PAGE }),
    paymentsToCheck(account.id),
    prisma.notificationSettings.findUnique({ where: { accountId: account.id }, select: { chainVerify: true } }),
    prisma.wallet.count({ where: { accountId: account.id, active: true, retiredAt: null } }),
  ]);
  const verify = parseChainVerify(settings?.chainVerify);
  const loose = toCheck.items.some((p) => p.kind === 'unmatched');
  const candidates = canEdit && loose ? await ordersToMatch(account.id) : [];
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const [main, ...others] = summary.fiat;

  const href = (over: { show?: string; page?: string }) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ show: filter, q: query, ...over })) if (v) params.set(k, v);
    const qs = params.toString();
    return `/dashboard/crypto${qs ? `?${qs}` : ''}`;
  };

  return (
    <>
      <PageHeader
        title="Crypto payments"
        description="Every crypto payment for your orders, and the ones that need you. The money is already in your own wallets: MethodePay never holds it."
        action={
          <a href="/dashboard/crypto/export" className="btn-ghost !py-2 !text-xs">
            Export last 12 months
          </a>
        }
      />

      {verify.enabled && verify.watch && workerState(toCheck.workerSeen) !== 'ok' ? (
        <Banner>
          MethodePay is not looking for payments in the background right now. They are still found while the buyer keeps the payment page open, and
          buyers can paste their transaction ID. Payments that arrive meanwhile are matched as soon as it runs again.
        </Banner>
      ) : null}

      {addresses && !(verify.enabled && verify.watch) ? (
        <Banner
          action={
            <Link href="/dashboard/wallets#verification" className="btn-ghost !py-2 !text-xs">
              Open the setting
            </Link>
          }
        >
          Buyers have to paste a transaction ID after paying. Switch on &ldquo;Find payments by themselves&rdquo; and most payments are matched without it.
        </Banner>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Paid orders, 30 days"
          value={main ? formatMoney(main.cents, main.currency) : formatMoney(0, 'USD')}
          hint={others.length ? `and ${others.map((o) => formatMoney(o.cents, o.currency)).join(', ')}` : 'Order value, refunds left out'}
        />
        <StatTile label="Payments, 30 days" value={String(summary.paid)} />
        <StatTile label="Being checked" value={String(summary.confirming)} hint="Reported or seen, not paid yet" />
        <StatTile
          label="For you to check"
          value={`${toCheck.items.length}${toCheck.more ? '+' : ''}`}
          tone={toCheck.items.length ? 'warn' : 'default'}
          hint={toCheck.items.length ? 'Listed below' : 'Nothing needs you'}
        />
      </div>

      {toCheck.items.length ? (
        <div className="mb-6">
          <Section
            title="Payments to check"
            description="Money that reached your wallet but could not be tied to an order with certainty. If you know which order it is for, pick it: the payment is checked on the blockchain again, then the order is marked paid and delivered."
          >
            <ul className="divide-y divide-ink-600/50">
              {toCheck.items.map((p) => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-white">
                      {p.amount}
                      {p.order ? (
                        <>
                          {' · '}
                          <Link className="underline" href={`/dashboard/orders/${p.order.id}`}>
                            Order {p.order.ref}
                          </Link>
                        </>
                      ) : null}
                    </p>
                    <p className="text-xs text-ink-300">{p.note}</p>
                    <p className="text-xs text-ink-400">
                      {p.network} · {utc(p.at)} UTC ·{' '}
                      <a className="underline" href={p.url} target="_blank" rel="noreferrer">
                        See the transaction
                      </a>
                    </p>
                  </div>
                  {canEdit ? (
                    <div className={`flex flex-wrap items-start gap-2 ${p.kind === 'unmatched' ? 'w-full' : ''}`}>
                      {p.kind === 'unmatched' && candidates.length ? (
                        <ActionForm action={assignPaymentAction} className="min-w-0 max-w-full space-y-2">
                          <input type="hidden" name="id" value={p.id} />
                          <div className="flex flex-wrap items-center gap-2">
                          <select name="orderId" required defaultValue="" aria-label={`Order that ${p.amount} pays`} className="input !w-64 max-w-full !py-1.5 !text-xs">
                            <option value="" disabled>
                              Which order is it for?
                            </option>
                            {candidates.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.ref} · {formatMoney(o.amountCents, o.currency)} · {o.buyerName} · {o.createdAt.toISOString().slice(0, 10)}
                              </option>
                            ))}
                          </select>
                          <SubmitButton className="!px-3 !py-1.5 !text-xs" confirm={`Use ${p.amount} to pay this order? The order is marked paid and delivered.`}>
                            Mark paid
                          </SubmitButton>
                          </div>
                        </ActionForm>
                      ) : null}
                      <ActionForm action={dismissPaymentAction} className="">
                        <input type="hidden" name="kind" value={p.kind} />
                        <input type="hidden" name="id" value={p.id} />
                        <SubmitButton
                          variant="ghost"
                          className="!px-3 !py-1.5 !text-xs"
                          confirm="Take this payment off the list? Nothing happens to the money or to any order."
                        >
                          {p.kind === 'review' ? 'Done' : 'Not for an order'}
                        </SubmitButton>
                      </ActionForm>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {CRYPTO_FILTERS.map((f) => (
          <Link
            key={f.id}
            href={href({ show: f.id })}
            aria-current={f.id === filter ? 'true' : undefined}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              f.id === filter ? 'border-mint/50 bg-mint/10 text-mint' : 'border-ink-600 bg-ink-800/60 text-ink-300 hover:text-white'
            }`}
          >
            {f.label}
          </Link>
        ))}
        <form action="/dashboard/crypto" className="flex w-full gap-2 sm:ml-auto sm:w-auto">
          {filter ? <input type="hidden" name="show" value={filter} /> : null}
          <input name="q" defaultValue={query} placeholder="Order, buyer or transaction ID" aria-label="Search crypto payments" className="input min-w-0 flex-1 !py-2 !text-xs sm:!w-60" />
          <button type="submit" className="btn-ghost !py-2 !text-xs">
            Search
          </button>
        </form>
      </div>

      <Section>
        {rows.length === 0 ? (
          <EmptyState
            title={query || filter ? 'Nothing matches that' : 'No crypto payments yet'}
            description={
              query || filter
                ? 'Try a different filter, or clear the search.'
                : addresses
                  ? 'They appear here as soon as a buyer chooses crypto and gets an amount to send.'
                  : 'Add the addresses you want to be paid at, then buyers can choose crypto.'
            }
            action={
              query || filter ? (
                <Link href="/dashboard/crypto" className="btn-ghost">
                  Clear filters
                </Link>
              ) : addresses ? undefined : (
                <Link href="/dashboard/wallets" className="btn-primary">
                  Add a payout address
                </Link>
              )
            }
          />
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full min-w-[980px]">
              <thead className="border-b border-ink-600/70">
                <tr>
                  <th className="table-head">Order</th>
                  <th className="table-head">Buyer</th>
                  <th className="table-head">Crypto</th>
                  <th className="table-head whitespace-nowrap">Order value</th>
                  <th className="table-head">Status</th>
                  <th className="table-head">Transaction</th>
                  <th className="table-head">Placed (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-600/50">
                {rows.map((r) => (
                  <tr key={r.id} className="transition hover:bg-ink-700/30">
                    <td className="table-cell">
                      <Link href={`/dashboard/orders/${r.id}`} className="whitespace-nowrap font-medium text-white hover:text-mint">
                        {r.ref}
                      </Link>
                    </td>
                    <td className="table-cell">
                      <span className="block text-ink-100">{r.buyerName}</span>
                      <span className="block text-xs text-ink-400">{r.buyerEmail}</span>
                    </td>
                    <td className="table-cell whitespace-nowrap">
                      <Received row={r} />
                    </td>
                    <td className="table-cell tabular-nums">{formatMoney(r.amountCents, r.currency)}</td>
                    <td className="table-cell">
                      <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${TONES[r.state.tone]}`}>{r.state.label}</span>
                      {r.state.note ? <span className="mt-1 block max-w-[220px] text-xs text-ink-400">{r.state.note}</span> : null}
                    </td>
                    <td className="table-cell whitespace-nowrap font-mono text-xs">
                      {r.txid ? (
                        r.url ? (
                          <a href={r.url} target="_blank" rel="noreferrer" className="underline" title={r.txid}>
                            {short(r.txid)}
                          </a>
                        ) : (
                          <span title={r.txid}>{short(r.txid)}</span>
                        )
                      ) : (
                        <span className="font-sans text-ink-400">{r.state.label === 'Paid' ? 'Not recorded' : 'None yet'}</span>
                      )}
                    </td>
                    <td className="table-cell whitespace-nowrap text-xs text-ink-400">{utc(r.createdAt)}</td>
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
            Page {page} of {pages} · {total} payments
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

      {summary.byCoin.length ? (
        <div className="mt-6">
          <Section
            title="Received by coin, 30 days"
            description={`What arrived for paid orders, in the coin itself.${
              summary.withoutAmount ? ` ${summary.withoutAmount} more ${summary.withoutAmount === 1 ? 'order was' : 'orders were'} confirmed by hand, so the coin amount is not known.` : ''
            }`}
          >
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {summary.byCoin.map((c) => (
                <li key={`${c.network}:${c.coin}`} className="flex items-center gap-3 rounded-xl border border-ink-600/70 px-3.5 py-3">
                  <Coin symbol={c.coin} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium tabular-nums text-white">
                      {c.amount} {c.coin}
                    </span>
                    <span className="block text-xs text-ink-400">
                      {c.networkName} · {c.payments} payment{c.payments === 1 ? '' : 's'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      ) : null}
    </>
  );
}
