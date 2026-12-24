import { orderedName } from '@/lib/items';
import Link from 'next/link';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { loadMerchantContext } from '@/lib/gateway/context';
import { incompleteMethods } from '@/lib/gateway/resolve';
import { formatMoney } from '@/lib/money';
import { productLinks } from '@/lib/domains/origin';
import { methodName } from '@/lib/labels';
import { RANGES, loadMetrics, parseRange } from '@/lib/dashboard-metrics';
import { StatusBadge } from '@/components/ui';
import { Icon } from '@/components/dash-icons';
import { WalletCard, WalletCardLoading } from '@/components/wallet-card';
import { CopyButton } from '@/components/copy-button';
import { RankedBars, RevenueChart, Sparkline } from '@/components/dash-charts';

export const metadata: Metadata = { title: 'Overview' };
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function Card({
  title,
  description,
  href,
  hrefLabel = 'View all',
  children,
  className = '',
}: {
  title: string;
  description?: string;
  href?: string;
  hrefLabel?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`card flex flex-col ${className}`}>
      <header className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-white">{title}</h2>
          {description ? <p className="mt-0.5 text-[13px] text-ink-400">{description}</p> : null}
        </div>
        {href ? (
          <Link href={href} className="shrink-0 text-[13px] font-medium text-mint hover:underline">
            {hrefLabel}
          </Link>
        ) : null}
      </header>
      <div className="flex-1 px-5 pb-5 pt-2">{children}</div>
    </section>
  );
}

/** Signed change vs the previous period; colour says whether it is good news. */
function Delta({ current, previous, invert = false, percentPoints = false }: { current: number; previous: number; invert?: boolean; percentPoints?: boolean }) {
  if (!previous && !current) return <span className="text-xs text-ink-400">No change</span>;
  if (!previous) return <span className="text-xs font-medium text-ink-300">New</span>;
  const change = percentPoints ? (current - previous) * 100 : ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(change * 10) / 10;
  if (rounded === 0) return <span className="text-xs text-ink-400">No change</span>;
  const up = rounded > 0;
  const good = invert ? !up : up;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums ${
        good ? 'bg-[#ecfdf3] text-[#067647]' : 'bg-[#fef3f2] text-[#b42318]'
      }`}
    >
      <svg viewBox="0 0 12 12" className={`h-3 w-3 ${up ? '' : 'rotate-180'}`} aria-hidden>
        <path d="M6 2.5 9.5 7h-7z" fill="currentColor" />
      </svg>
      <span className="sr-only">{up ? 'Up' : 'Down'} </span>
      {Math.abs(rounded)}
      {percentPoints ? ' pts' : '%'}
    </span>
  );
}

function Kpi({
  label,
  value,
  delta,
  foot,
  spark,
}: {
  label: string;
  value: string;
  delta: React.ReactNode;
  foot: string;
  spark?: React.ReactNode;
}) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="text-[13px] font-medium text-ink-300">{label}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="text-[22px] font-semibold leading-none tracking-tight text-white tabular-nums sm:text-[28px]">{value}</p>
        <span className="hidden sm:block">{spark}</span>
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-ink-400">
        {delta}
        <span>{foot}</span>
      </p>
    </div>
  );
}

export default async function OverviewPage(props: { searchParams: Promise<{ range?: string }> }) {
  const searchParams = await props.searchParams;
  const { account, user } = await requireTenant();
  const linkTo = await productLinks(account);
  const days = parseRange(searchParams.range);
  const [ctx, m, recent, liveProducts, setup] = await Promise.all([
    loadMerchantContext(account.id),
    loadMetrics(account.id, days),
    prisma.order.findMany({
      where: { accountId: account.id },
      orderBy: { createdAt: 'desc' },
      take: 7,
      include: { product: { select: { name: true } } },
    }),
    prisma.product.findMany({
      where: { accountId: account.id, active: true, linkOnly: false },
      orderBy: { createdAt: 'desc' },
      take: 3,
      select: { name: true, slug: true },
    }),
    Promise.all([
      prisma.product.count({ where: { accountId: account.id, linkOnly: false } }),
      prisma.wallet.count({ where: { accountId: account.id, active: true } }),
      prisma.notificationSettings.findUnique({
        where: { accountId: account.id },
        select: { telegramBotTokenEnc: true, telegramChatId: true },
      }),
      prisma.order.count({ where: { accountId: account.id, status: 'PAID' } }),
    ]),
  ]);
  const [productCount, walletCount, notify, paidCount] = setup;

  const c = m.currency;
  const fmt = (v: number) => formatMoney(v, c);
  const live = ctx.methods.filter((x) => x.enabled);
  const incomplete = incompleteMethods(ctx);
  const firstName = (user.name ?? '').split(' ')[0];
  const vs = `vs previous ${days} days`;

  // Weekly buckets keep the sparklines readable at every range.
  const bucket = days === 7 ? 1 : 7;
  const buckets = (pick: (p: (typeof m.series)[number]) => number) => {
    // Anchored at today so the last point is a full bucket, not a partial week.
    const out: number[] = [];
    for (let end = m.series.length; end - bucket >= 0; end -= bucket) {
      out.unshift(m.series.slice(end - bucket, end).reduce((s, p) => s + pick(p), 0));
    }
    return out;
  };

  const checklist = [
    { done: live.length > 0 && incomplete.length === 0, label: 'Switch on a payment method', href: '/dashboard/methods' },
    { done: productCount > 0, label: 'Add your first product', href: '/dashboard/products/new' },
    { done: walletCount > 0, label: 'Add a payout address for crypto', href: '/dashboard/wallets' },
    { done: Boolean(notify?.telegramBotTokenEnc && notify?.telegramChatId), label: 'Get Telegram alerts for new orders', href: '/dashboard/notifications' },
    { done: paidCount > 0, label: 'Take your first payment', href: liveProducts[0] ? '/dashboard/products' : '/dashboard/products/new' },
  ];
  const doneCount = checklist.filter((i) => i.done).length;

  const attention: { tone: 'warn' | 'info'; text: React.ReactNode; href: string; action: string }[] = [];
  if (m.awaiting > 0) {
    attention.push({
      tone: 'warn',
      text: (
        <>
          <strong className="font-semibold text-white">
            {m.awaiting} order{m.awaiting === 1 ? '' : 's'} awaiting verification.
          </strong>{' '}
          Buyers say they paid; nothing is delivered until you confirm.
        </>
      ),
      href: '/dashboard/orders?status=AWAITING_VERIFICATION',
      action: 'Review',
    });
  }
  if (live.length === 0) {
    attention.push({
      tone: 'warn',
      text: (
        <>
          <strong className="font-semibold text-white">No way to pay you yet.</strong> Set up a payment method to start taking orders.
        </>
      ),
      href: '/onboarding/setup/store',
      action: 'Set up payments',
    });
  }
  for (const x of incomplete.filter((i) => i.testMode)) {
    attention.push({
      tone: 'warn',
      text: (
        <>
          <strong className="font-semibold text-white">{x.label} is in test mode, so buyers do not see it.</strong> {x.hint}
        </>
      ),
      href: `/dashboard/methods/${x.key}`,
      action: 'Go live',
    });
  }
  const unfinished = incomplete.filter((i) => !i.testMode);
  if (unfinished.length > 0) {
    attention.push({
      tone: 'info',
      text: (
        <>
          <strong className="font-semibold text-white">
            {unfinished.length} payment method{unfinished.length === 1 ? '' : 's'} switched on but not live:
          </strong>{' '}
          {unfinished.map((x) => x.label).join(', ')}.
        </>
      ),
      href: '/dashboard/methods',
      action: 'Finish setup',
    });
  }

  return (
    <div className="space-y-6">
      {/* ------------------------------------------------------------ heading */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">{firstName ? `Good to see you, ${firstName}` : 'Overview'}</h1>
          <p className="mt-1 text-sm text-ink-400">
            {account.name} · last {days} days, in {c}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="Period" className="flex rounded-lg border border-ink-600 bg-[#fff] p-0.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            {RANGES.map((r) => (
              <Link
                key={r}
                href={r === 30 ? '/dashboard' : `/dashboard?range=${r}`}
                aria-current={r === days ? 'page' : undefined}
                className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  r === days ? 'bg-ink-700 text-white' : 'text-ink-400 hover:text-white'
                }`}
              >
                {r === 365 ? '12m' : `${r}d`}
              </Link>
            ))}
          </nav>
          <Link href="/dashboard/products/new" className="btn-primary">
            <Icon.plus className="h-4 w-4" />
            New product
          </Link>
        </div>
      </div>

      {/* ------------------------------------------------------------- wallet */}
      <Suspense fallback={<WalletCardLoading />}>
        <WalletCard accountId={account.id} />
      </Suspense>

      {/* ------------------------------------------------------ launch checklist */}
      {doneCount < checklist.length ? (
        <section aria-label="Launch checklist" className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-white">Finish setting up your store</h2>
              <p className="mt-0.5 text-[13px] text-ink-400">
                {doneCount} of {checklist.length} done
              </p>
            </div>
            <div className="h-2 w-40 overflow-hidden rounded-full bg-ink-700" role="progressbar" aria-valuemin={0} aria-valuemax={checklist.length} aria-valuenow={doneCount} aria-label="Setup progress">
              <div className="h-2 rounded-full bg-[#1f8a62]" style={{ width: `${(doneCount / checklist.length) * 100}%` }} />
            </div>
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {checklist.map((item) => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  className={`flex h-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-[13px] transition-colors ${
                    item.done ? 'border-ink-600 bg-ink-900 text-ink-400' : 'border-ink-600 text-white hover:border-ink-500 hover:bg-ink-900'
                  }`}
                >
                  <span
                    className={`mt-px grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
                      item.done ? 'border-[#1f8a62] bg-[#1f8a62] text-[#fff]' : 'border-ink-500'
                    }`}
                    aria-hidden
                  >
                    {item.done ? (
                      <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M2.5 6.2 5 8.5l4.5-5" />
                      </svg>
                    ) : null}
                  </span>
                  <span className={item.done ? 'line-through decoration-ink-500' : ''}>
                    <span className="sr-only">{item.done ? 'Done: ' : 'To do: '}</span>
                    {item.label}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* ---------------------------------------------------- needs attention */}
      {attention.length ? (
        <section aria-label="Needs your attention" className="card divide-y divide-ink-600 overflow-hidden">
          {attention.map((a) => (
            <div key={a.href} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${a.tone === 'warn' ? 'bg-[#fffaeb] text-[#b54708]' : 'bg-ink-700 text-ink-300'}`}
                aria-hidden
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                  <path d="M12 8v5M12 16.5v.01" />
                  <circle cx="12" cy="12" r="9" />
                </svg>
              </span>
              <p className="min-w-0 flex-1 text-sm text-ink-300">{a.text}</p>
              <Link href={a.href} className="btn-ghost !py-1.5 !text-[13px]">
                {a.action}
              </Link>
            </div>
          ))}
        </section>
      ) : null}

      {/* --------------------------------------------------------------- KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi
          label="Net revenue"
          value={fmt(m.net.current)}
          delta={<Delta current={m.net.current} previous={m.net.previous} />}
          foot={m.refunds.current ? `${vs} · after ${fmt(m.refunds.current)} refunded` : vs}
          spark={<Sparkline values={buckets((p) => p.cents)} title={`Revenue per ${bucket === 1 ? 'day' : 'week'}`} />}
        />
        <Kpi
          label="Paid orders"
          value={m.paidOrders.current.toLocaleString('en')}
          delta={<Delta current={m.paidOrders.current} previous={m.paidOrders.previous} />}
          foot={vs}
          spark={<Sparkline values={buckets((p) => p.orders)} title={`Paid orders per ${bucket === 1 ? 'day' : 'week'}`} />}
        />
        <Kpi
          label="Checkout conversion"
          value={`${(m.conversion.current * 100).toFixed(1)}%`}
          delta={<Delta current={m.conversion.current} previous={m.conversion.previous} percentPoints />}
          foot={`${m.conversion.paid} of ${m.conversion.started} paid${m.pending.orders ? ` · ${fmt(m.pending.cents)} still unpaid` : ''}`}
        />
        <Kpi
          label="Average order"
          value={fmt(m.aov.current)}
          delta={<Delta current={m.aov.current} previous={m.aov.previous} />}
          foot={vs}
        />
      </div>

      {/* ------------------------------------------------------ revenue + mix */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card
          title="Revenue"
          description={`Money received per day, ${fmt(m.gross.current)} in total`}
          href="/dashboard/reports"
          hrefLabel="Reports"
          className="xl:col-span-2"
        >
          {m.gross.current || m.gross.previous ? (
            <RevenueChart points={m.series} currency={c} label={`Last ${days} days`} />
          ) : (
            <div className="grid h-[260px] place-items-center rounded-xl border border-dashed border-ink-600 text-center">
              <div>
                <p className="text-sm font-medium text-white">No payments in this period</p>
                <p className="mt-1 text-[13px] text-ink-400">Paid orders show up here day by day.</p>
              </div>
            </div>
          )}
        </Card>

        <Card title="By payment method" description="Share of revenue this period" href="/dashboard/methods" hrefLabel="Manage">
          <RankedBars
            rows={m.byMethod.map((r) => ({ ...r, label: r.key === 'other' ? 'Other methods' : methodName(r.key) }))}
            currency={c}
            empty="No paid orders in this period yet."
          />
        </Card>
      </div>

      {/* ------------------------------------------------- orders + products */}
      <div className="grid gap-4 xl:grid-cols-3">
        <section className="card overflow-hidden xl:col-span-2">
          <header className="flex items-center justify-between gap-3 px-5 pb-3 pt-4">
            <div>
              <h2 className="text-[15px] font-semibold text-white">Recent orders</h2>
              <p className="mt-0.5 text-[13px] text-ink-400">Every checkout, including unfinished ones</p>
            </div>
            <Link href="/dashboard/orders" className="text-[13px] font-medium text-mint hover:underline">
              View all
            </Link>
          </header>
          {recent.length === 0 ? (
            <p className="px-5 pb-8 pt-2 text-sm text-ink-400">No orders yet. Share a checkout link and they appear here.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] table-fixed text-sm">
                <colgroup>
                  <col className="w-[32%]" />
                  <col className="w-[30%]" />
                  <col className="w-[22%]" />
                  <col className="w-[16%]" />
                </colgroup>
                <thead className="border-y border-ink-600">
                  <tr>
                    <th scope="col" className="table-head !py-2.5 !pl-5">Buyer</th>
                    <th scope="col" className="table-head !py-2.5">Product</th>
                    <th scope="col" className="table-head !py-2.5">Status</th>
                    <th scope="col" className="table-head !py-2.5 !pr-5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-600">
                  {recent.map((o) => (
                    <tr key={o.id} className="transition-colors hover:bg-ink-900">
                      <td className="py-3 pl-5 pr-4">
                        <Link href={`/dashboard/orders/${o.id}`} className="block truncate font-medium text-white hover:underline">
                          {o.buyerName}
                        </Link>
                        <span className="block truncate text-xs text-ink-400">
                          {o.ref} · {o.createdAt.toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="block truncate text-ink-300">{orderedName(o, o.product.name)}</span>
                        <span className="block truncate text-xs text-ink-400">{o.paymentMethod ? methodName(o.paymentMethod) : '—'}</span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="py-3 pl-4 pr-5 text-right font-medium tabular-nums text-white">
                        {formatMoney(o.amountCents, o.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="grid content-start gap-4">
          <Card title="Top buyers" description="By paid revenue this period" href="/dashboard/customers">
            {m.topBuyers.length === 0 ? (
              <p className="py-6 text-sm text-ink-400">No paid orders in this period yet.</p>
            ) : (
              <ul className="space-y-3">
                {m.topBuyers.map((b) => (
                  <li key={b.email}>
                    <Link href={`/dashboard/customers/${encodeURIComponent(b.email)}`} className="flex items-center gap-3 rounded-lg hover:bg-ink-900">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e6f2ec] text-xs font-semibold text-[#0f3b33]">
                        {(b.name || b.email).slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-white">{b.name}</span>
                        <span className="block truncate text-xs text-ink-400">
                          {b.orders} order{b.orders === 1 ? '' : 's'}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-white">{fmt(b.cents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Top products" description="By revenue this period" href="/dashboard/products">
            <RankedBars
              rows={m.byProduct.map((p) => ({ ...p, label: p.name }))}
              currency={c}
              empty="No sales in this period yet."
            />
          </Card>

          {liveProducts.length ? (
            <Card title="Checkout links" description="Share these to take orders">
              <ul className="space-y-3">
                {liveProducts.map((p) => {
                  const url = linkTo(p.slug);
                  return (
                    <li key={p.slug} className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-white">{p.name}</span>
                        <span className="block truncate text-xs text-ink-400">{url.replace(/^https?:\/\//, '')}</span>
                      </span>
                      <CopyButton value={url} />
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
