import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { coinInfo, networkInfo } from '@/lib/crypto-catalog';
import { shortAddress } from '@/lib/orbit/address';
import { readBalances, type CoinBalance, type SavedAddress } from '@/lib/orbit/balances';
import { fromUnits } from '@/lib/orbit/units';
import { Banner, EmptyState, PageHeader, Section } from '@/components/ui';

export const metadata: Metadata = { title: 'Wallet balance' };
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** Up to eight decimals, cut and never rounded up. */
function amount(units: bigint, decimals: number): string {
  const [whole, frac = ''] = fromUnits(units, decimals).split('.');
  const shown = frac.slice(0, 8).replace(/0+$/, '');
  if (units > 0n && whole === '0' && !shown) return 'less than 0.00000001';
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (shown ? `.${shown}` : '');
}

function CoinRow({ row }: { row: CoinBalance }) {
  const info = coinInfo(row.coin);
  const unread = row.addresses.filter((a) => a.units === null).length;
  const nothing = unread === row.addresses.length;
  const networks = [...new Set(row.addresses.map((a) => a.networkName))];
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-3.5 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold text-[#fff]" style={{ background: info?.color ?? '#64748b' }}>
          {info?.glyph ?? row.coin.slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-white">{info?.name ?? row.coin}</span>
          <span className="block truncate text-xs text-ink-400">{networks.join(' · ')}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-semibold tabular-nums text-white">
            {nothing ? 'Not available' : row.usdCents === null ? 'No price right now' : formatMoney(row.usdCents, 'USD')}
          </span>
          <span className={`block text-xs tabular-nums ${unread ? 'text-amber-200' : 'text-ink-400'}`}>
            {nothing ? 'Could not be read' : `${unread ? 'at least ' : ''}${amount(row.units, row.decimals)} ${row.coin}`}
          </span>
        </span>
        <span aria-hidden className="shrink-0 text-ink-400 transition group-open:rotate-180">
          ▾
        </span>
      </summary>
      <ul className="mb-3.5 divide-y divide-ink-600/50 rounded-xl border border-ink-600/60 px-3.5">
        {row.addresses.map((a) => (
          <li key={`${a.chain}:${a.address}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-xs">
            <span className="min-w-0">
              <span className="block text-ink-100">
                {a.networkName}
                {a.label ? <span className="text-ink-400"> · {a.label}</span> : null}
              </span>
              <a href={a.explorer} target="_blank" rel="noreferrer noopener" title={a.address} className="font-mono text-[11px] text-ink-300 underline hover:text-white">
                {shortAddress(a.address)}
              </a>
            </span>
            <span className={`tabular-nums ${a.units === null ? 'text-amber-200' : 'text-ink-100'}`}>
              {a.units === null ? 'Could not be read' : `${amount(a.units, a.decimals)} ${a.coin}`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

async function Balance({ saved }: { saved: SavedAddress[] }) {
  const b = await readBalances(saved);
  const all = b.coins.flatMap((c) => c.addresses);
  const unread = all.filter((a) => a.units === null).length;
  const unpriced = b.coins.filter((c) => c.usdCents === null && c.units > 0n).map((c) => c.coin);
  const nothing = b.coins.every((c) => c.usdCents === null || c.addresses.every((a) => a.units === null));
  return (
    <>
      <div className="card mb-6 p-6">
        <p className="text-sm text-ink-300">Total balance</p>
        <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-white sm:text-4xl">
          {nothing ? 'Not available' : `${b.complete ? '' : 'At least '}${formatMoney(b.totalUsdCents, 'USD')}`}
        </p>
        <p className="mt-2 text-xs text-ink-400">
          {all.length} {all.length === 1 ? 'balance' : 'balances'} on {new Set(all.map((a) => a.chain)).size} network
          {new Set(all.map((a) => a.chain)).size === 1 ? '' : 's'} · read at {b.at.toISOString().slice(11, 16)} UTC, at today&rsquo;s prices
        </p>
      </div>

      {unread || unpriced.length ? (
        <Banner tone="warn">
          {unread ? `${unread} of ${all.length} balances could not be read right now and are not in the total. ` : ''}
          {unpriced.length ? `There is no reliable price for ${unpriced.join(', ')} right now, so it is not in the total. ` : ''}
          Your money is not affected. Refresh in a minute to try again.
        </Banner>
      ) : null}

      {b.coins.length ? (
        <Section title="Your coins" description="One line per coin, all networks added together. Open a line to see each address.">
          <div className="-my-3.5 divide-y divide-ink-600/50">
            {b.coins.map((c) => (
              <CoinRow key={c.coin} row={c} />
            ))}
          </div>
        </Section>
      ) : null}

      {b.unsupported.length ? (
        <div className="mt-6">
          <Section title="Not included" description="MethodePay cannot read balances on these networks yet. Check them in your own wallet app.">
            <ul className="space-y-2 text-sm">
              {b.unsupported.map((w) => (
                <li key={`${w.coin}:${w.network}:${w.address}`} className="flex flex-wrap justify-between gap-x-4 text-ink-200">
                  <span>
                    {w.coin} on {networkInfo(w.coin, w.network)?.label ?? (w.network || 'an unnamed network')}
                  </span>
                  <span className="font-mono text-xs text-ink-400" title={w.address}>
                    {shortAddress(w.address)}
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

function Reading() {
  return (
    <div className="card p-6" role="status">
      <p className="text-sm text-ink-300">Total balance</p>
      <div aria-hidden className="mt-2 h-9 w-48 animate-pulse rounded-lg bg-ink-700" />
      <p className="mt-3 text-xs text-ink-400">Reading your addresses on the blockchain. This can take a few seconds.</p>
    </div>
  );
}

export default async function BalancePage() {
  const { account } = await requireTenant();
  const saved = await prisma.wallet.findMany({
    where: { accountId: account.id, retiredAt: null },
    orderBy: [{ sortOrder: 'asc' }, { coin: 'asc' }, { priority: 'asc' }, { createdAt: 'asc' }],
    select: { coin: true, network: true, address: true, label: true },
  });

  return (
    <>
      <PageHeader
        title="Wallet balance"
        description="Everything in your payout addresses, in one place. It includes money that did not come through MethodePay, because it is the full balance of each address."
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard/wallets" className="btn-ghost !py-2 !text-xs">
              Manage addresses
            </Link>
            {saved.length ? (
              <a href="/dashboard/balance" className="btn-ghost !py-2 !text-xs">
                Refresh
              </a>
            ) : null}
          </div>
        }
      />
      {saved.length ? (
        <>
          <Suspense fallback={<Reading />}>
            <Balance saved={saved} />
          </Suspense>
          <p className="mt-6 text-xs text-ink-400">
            The coins stay in your own wallets. MethodePay can only look: to send or withdraw, use your wallet app. Never give your recovery phrase or
            private key to anyone, including us. Balances are kept for up to a minute.
          </p>
        </>
      ) : (
        <EmptyState
          title="No addresses yet"
          description="Add the addresses you want to be paid at. Their balances are then added up here."
          action={
            <Link href="/dashboard/wallets" className="btn-primary">
              Add an address
            </Link>
          }
        />
      )}
    </>
  );
}
