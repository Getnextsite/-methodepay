import type { Metadata } from 'next';
import Link from 'next/link';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { Field, PageHeader, Section, StatTile } from '@/components/ui';
import { autoVerifiable } from '@/lib/chain/networks';
import { parseChainVerify } from '@/lib/chain/settings';
import { FINALITY_STEPS } from '@/lib/orbit/finality';
import { ORBIT_NETWORKS } from '@/lib/orbit/registry';
import { SHORT_CHOICES } from '@/lib/orbit/amounts';
import { workerState } from '@/lib/orbit/health';
import { recentAudit } from '@/lib/audit';
import { paymentsToCheck, watchable } from '@/lib/orbit/engine';
import { CRYPTO_CATALOG, byNetworkOrder, coinInfo, firstPerNetwork, networkInfo, networkKey } from '@/lib/crypto-catalog';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { AddWalletForm, type CatalogCoin } from './add-form';
import {
  makeFirstAction,
  moveCoinAction,
  preferNetworkAction,
  removeWalletAction,
  saveVerifyAction,
  toggleWalletAction,
  updateAddressAction,
} from './actions';

export const metadata: Metadata = { title: 'Wallets' };
export const dynamic = 'force-dynamic';

function workerLine(seen: Date | null): string {
  if (workerState(seen) === 'ok') return 'Background checks are running.';
  return 'Background checks are not running right now. Payments are still found while the buyer keeps the payment page open.';
}

/** A coin's addresses by network, networks and addresses both in the order buyers get them. */
function networksOf<T extends { network: string; preferredNetwork: boolean }>(symbol: string, rows: T[]) {
  return byNetworkOrder(symbol, firstPerNetwork(symbol, rows)).map(({ network }) => ({
    network,
    addresses: rows.filter((r) => networkKey(symbol, r.network) === networkKey(symbol, network)),
  }));
}

export default async function WalletsPage() {
  const { account, role } = await requireTenant();
  const canEdit = role === 'OWNER' || role === 'ADMIN';
  const [wallets, notifications, cryptoMethod, history, toCheck] = await Promise.all([
    prisma.wallet.findMany({
      where: { accountId: account.id, retiredAt: null },
      orderBy: [{ sortOrder: 'asc' }, { coin: 'asc' }, { priority: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.notificationSettings.findUnique({ where: { accountId: account.id } }),
    prisma.paymentMethodConfig.findUnique({
      where: { accountId_key: { accountId: account.id, key: 'crypto' } },
      select: { enabled: true },
    }),
    recentAudit(account.id, 'address.'),
    paymentsToCheck(account.id),
  ]);
  const verify = parseChainVerify(notifications?.chainVerify);

  // Coins in the order buyers see them, each with its networks.
  const groups = new Map<string, typeof wallets>();
  for (const w of wallets) groups.set(w.coin, [...(groups.get(w.coin) ?? []), w]);
  const coins = [...groups.entries()].map(([c, rows]) => [c, rows] as const);

  const catalog: CatalogCoin[] = CRYPTO_CATALOG.map((c) => ({
    symbol: c.symbol,
    name: c.name,
    color: c.color,
    glyph: c.glyph,
    networks: c.networks.map((n) => ({
      id: n.id,
      label: n.label,
      hint: n.hint,
      format: n.format,
      autoVerified: autoVerifiable(c.symbol, n.id),
    })),
  }));
  const saved: Record<string, string[]> = Object.fromEntries(coins.map(([c, rows]) => [c, rows.map((r) => r.network)]));

  // What buyers are offered: one address per coin and network.
  const live = coins.flatMap(([c, rows]) => firstPerNetwork(c, rows.filter((r) => r.active)));
  const auto = live.filter((w) => autoVerifiable(w.coin, w.network));

  return (
    <>
      <PageHeader
        title="Wallets"
        description="The coins and networks buyers can pay with when they choose Pay with Crypto. Funds go straight to your wallets: MethodePay never holds them and cannot move them."
        action={
          wallets.length ? (
            <Link href="/dashboard/balance" className="btn-ghost !py-2 !text-xs">
              See your balance
            </Link>
          ) : undefined
        }
      />

      {!cryptoMethod?.enabled && wallets.length > 0 ? (
        <div className="mb-6 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          Pay with Crypto is switched off, so buyers do not see these wallets.{' '}
          <Link href="/dashboard/methods" className="underline">
            Switch it on under Payment methods
          </Link>
          .
        </div>
      ) : null}

      {toCheck.items.length ? (
        <div className="mb-6 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          Some payments need you.{' '}
          <Link href="/dashboard/crypto" className="underline">
            See them under Crypto payments
          </Link>
          .
        </div>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatTile label="Coins offered" value={String(new Set(live.map((w) => w.coin)).size)} />
        <StatTile label="Networks offered" value={String(live.length)} hint={wallets.length > live.length ? `${wallets.length - live.length} more on standby or hidden` : undefined} />
        <StatTile
          label="Verified automatically"
          value={`${auto.length} of ${live.length}`}
          tone={live.length && auto.length === live.length ? 'good' : 'default'}
          hint={verify.enabled ? 'On the blockchain, once the buyer submits the TXID' : 'Automatic verification is off'}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <Section
          title="Your coins"
          description="Buyers pick a coin, then a network, in this order. Save several addresses per network: buyers see one, the others stand by."
        >
          {coins.length === 0 ? (
            <p className="text-sm text-ink-400">No wallet yet. Add your first coin on the right; Pay with Crypto stays hidden until you do.</p>
          ) : (
            <div className="space-y-3">
              {coins.map(([symbol, rows], index) => {
                const info = coinInfo(symbol);
                const networks = networksOf(symbol, rows);
                const shown = networks.filter((n) => n.addresses.some((a) => a.active)).length;
                return (
                  <details key={symbol} className="group rounded-xl border border-ink-600/70 bg-ink-900/40" open={coins.length <= 3}>
                    <summary className="flex cursor-pointer list-none items-center gap-3 px-3.5 py-3 [&::-webkit-details-marker]:hidden">
                      <span
                        aria-hidden
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold text-[#fff]"
                        style={{ background: info?.color ?? '#64748b' }}
                      >
                        {info?.glyph ?? symbol.slice(0, 1)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-white">
                          {symbol} <span className="font-normal text-ink-400">{info?.name ?? ''}</span>
                        </span>
                        <span className="block truncate text-xs text-ink-400">
                          {networks.map((n) => networkInfo(symbol, n.network)?.label ?? n.network).join(' · ')}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-ink-300">
                        {shown}/{networks.length} shown
                      </span>
                      <span aria-hidden className="shrink-0 text-ink-400 transition group-open:rotate-180">
                        ▾
                      </span>
                    </summary>

                    <div className="space-y-2.5 border-t border-ink-600/60 p-3.5">
                      {networks.map(({ network, addresses }, netIndex, all) => {
                        const net = networkInfo(symbol, network);
                        const automatic = autoVerifiable(symbol, network);
                        const inUse = addresses.find((a) => a.active)?.id;
                        return (
                          <div key={network} className="rounded-lg border border-ink-600/60 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">
                                {net?.label ?? (network || 'No network')}
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                                    automatic ? 'bg-mint/10 text-mint' : 'bg-ink-700 text-ink-300'
                                  }`}
                                >
                                  {automatic ? 'Auto-verified' : 'Checked by hand'}
                                </span>
                              </p>
                              {all.length > 1 && netIndex === 0 ? (
                                <span className="text-[11px] text-ink-400">Offered first</span>
                              ) : canEdit && all.length > 1 ? (
                                <ActionForm action={preferNetworkAction} className="">
                                  <input type="hidden" name="coin" value={symbol} />
                                  <input type="hidden" name="network" value={network} />
                                  <SubmitButton variant="ghost" className="!px-2 !py-1 !text-[11px]">
                                    Offer first
                                  </SubmitButton>
                                </ActionForm>
                              ) : null}
                            </div>

                            <ul className="mt-2 divide-y divide-ink-600/50">
                              {addresses.map((w) => (
                                <li key={w.id} className="py-2.5 first:pt-1 last:pb-0">
                                  <p className="flex flex-wrap items-center gap-2 text-xs text-ink-200">
                                    {w.label || 'No label'}
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                                        w.id === inUse
                                          ? 'bg-mint/10 text-mint'
                                          : w.active
                                            ? 'bg-ink-700 text-ink-300'
                                            : 'bg-amber-400/15 text-amber-200'
                                      }`}
                                    >
                                      {w.id === inUse ? 'Buyers see this one' : w.active ? 'Standby' : 'Hidden'}
                                    </span>
                                  </p>
                                  <code className="mt-1.5 block break-all font-mono text-[11px] text-ink-300">{w.address}</code>
                                  {canEdit ? (
                                    <>
                                      <div className="mt-2 flex flex-wrap gap-1.5">
                                        {w.id !== inUse ? (
                                          <ActionForm action={makeFirstAction} className="">
                                            <input type="hidden" name="id" value={w.id} />
                                            <SubmitButton variant="ghost" className="!px-2 !py-1 !text-[11px]">
                                              Use this one
                                            </SubmitButton>
                                          </ActionForm>
                                        ) : null}
                                        <ActionForm action={toggleWalletAction} className="">
                                          <input type="hidden" name="id" value={w.id} />
                                          <input type="hidden" name="shown" value={w.active ? 'no' : 'yes'} />
                                          <SubmitButton variant="ghost" className="!px-2 !py-1 !text-[11px]">
                                            {w.active ? 'Hide' : 'Show'}
                                          </SubmitButton>
                                        </ActionForm>
                                        <ActionForm action={removeWalletAction} className="">
                                          <input type="hidden" name="id" value={w.id} />
                                          <SubmitButton
                                            variant="danger"
                                            className="!px-2 !py-1 !text-[11px]"
                                            confirm={`Remove this ${symbol} address on ${net?.label ?? network}? ${
                                              addresses.filter((a) => a.active && a.id !== w.id).length
                                                ? 'Buyers will see your next address instead.'
                                                : 'Buyers will no longer be offered this network.'
                                            }`}
                                          >
                                            Remove
                                          </SubmitButton>
                                        </ActionForm>
                                      </div>
                                      <details className="mt-2 text-xs">
                                        <summary className="cursor-pointer text-ink-400 hover:text-white">Edit</summary>
                                        <ActionForm action={updateAddressAction} className="mt-2 space-y-2">
                                          <input type="hidden" name="id" value={w.id} />
                                          <input
                                            name="label"
                                            defaultValue={w.label}
                                            maxLength={60}
                                            className="input text-xs"
                                            placeholder="Label, e.g. Main wallet"
                                            aria-label="Label"
                                          />
                                          <input
                                            name="address"
                                            defaultValue={w.address}
                                            className="input font-mono text-xs"
                                            spellCheck={false}
                                            aria-label="Receive address"
                                          />
                                          <input
                                            name="qrImageUrl"
                                            type="url"
                                            defaultValue={w.qrImageUrl ?? ''}
                                            className="input text-xs"
                                            placeholder="Custom QR image URL (optional, one is generated otherwise)"
                                            aria-label="QR image URL"
                                          />
                                          <SubmitButton variant="ghost" className="!px-2.5 !py-1.5 !text-xs">
                                            Save
                                          </SubmitButton>
                                        </ActionForm>
                                      </details>
                                    </>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}

                      {canEdit && coins.length > 1 ? (
                        <div className="flex gap-2 pt-1">
                          {index > 0 ? (
                            <ActionForm action={moveCoinAction} className="">
                              <input type="hidden" name="coin" value={symbol} />
                              <input type="hidden" name="direction" value="up" />
                              <SubmitButton variant="ghost" className="!px-2.5 !py-1 !text-[11px]">
                                ↑ Show earlier
                              </SubmitButton>
                            </ActionForm>
                          ) : null}
                          {index < coins.length - 1 ? (
                            <ActionForm action={moveCoinAction} className="">
                              <input type="hidden" name="coin" value={symbol} />
                              <input type="hidden" name="direction" value="down" />
                              <SubmitButton variant="ghost" className="!px-2.5 !py-1 !text-[11px]">
                                ↓ Show later
                              </SubmitButton>
                            </ActionForm>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </Section>

        {canEdit ? (
          <Section
            title="Add a coin"
            description="Pick a coin and paste an address for each network you accept. Addresses are checked against the network before they are saved."
          >
            <AddWalletForm catalog={catalog} saved={saved} />
          </Section>
        ) : null}
      </div>

      <div className="mt-6 space-y-6">
        <Section
          title="Address changes"
          description="Every change to where your money goes. The store's owners are also told by email, and by Telegram if it is connected."
        >
          {history.length ? (
            <ul className="space-y-2.5 text-sm">
              {history.map((h) => (
                <li key={h.id}>
                  <span className="text-ink-100">{h.note}</span>
                  <span className="block text-xs text-ink-400">
                    {h.actor} · {h.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-400">No changes recorded yet.</p>
          )}
        </Section>
        <div id="verification" className="scroll-mt-24">
        <Section
          title="Automatic verification"
          description="When a buyer submits their transaction ID, MethodePay looks it up on the blockchain: right address, right coin, enough of it, sent after the order was placed, with enough confirmations, and not already used for another order. Supported: BTC, LTC, ETH, BNB, POL, USDT/USDC on Ethereum, BNB Chain and Polygon, TRX/USDT/USDC on TRON, and SOL/USDT/USDC on Solana."
        >
          <ActionForm action={saveVerifyAction}>
            <label className="flex items-center gap-2.5 text-sm text-ink-100">
              <input type="checkbox" name="enabled" defaultChecked={verify.enabled} />
              Check crypto payments on the blockchain automatically
            </label>
            <label className="flex items-start gap-2.5 text-sm text-ink-100">
              <input type="checkbox" name="watch" defaultChecked={verify.watch} className="mt-1" />
              <span>
                Find payments by themselves
                <span className="mt-0.5 block text-xs text-ink-400">
                  Works for BTC, LTC, ETH, BNB, POL, SOL, TRX, and USDT and USDC on TRON, Solana, Ethereum, BNB Chain and Polygon. Buyers get an exact amount such
                  as 25.0413 USDT and do not have to paste a transaction ID. The extra is at most $0.10 for USDT and USDC, 1 TRX,
                  0.001 LTC or SOL, 0.0001 ETH or BNB, 0.1 POL, or 300 satoshi. A payment that is a little off is matched when no other order could be meant; anything else is listed under Crypto payments for you to check. ETH, BNB or
                  POL that an exchange sends from inside a smart contract cannot be found or checked: confirm those yourself. If your own address
                  for them passes money on at once, as some exchange deposit addresses do, buyers paste the transaction ID.
                  {wallets.some((w) => w.active && watchable(w.coin, w.network)) ? '' : ' Add one of those addresses first: you have none shown to buyers.'}
                  {verify.watch ? ` ${workerLine(toCheck.workerSeen)}` : ''}
                </span>
              </span>
            </label>
            <Field
              label="When a found payment is short"
              htmlFor="shortBps"
              hint="Exchanges often take their fee from the amount sent. Below what you accept, the buyer sees what arrived and is asked for the rest, at the same address. Half the amount or less is left for you to check."
            >
              <select id="shortBps" name="shortBps" defaultValue={String(verify.shortBps)} className="input">
                {SHORT_CHOICES.map((bps) => (
                  <option key={bps} value={bps}>
                    {bps ? `Accept it if it is up to ${bps / 100}% short` : 'Always ask the buyer for the rest'}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="How long to wait before a payment counts"
              htmlFor="finality"
              hint="A network can, rarely, drop its newest payments. Each confirmation makes that less likely. By size, small orders are delivered sooner, with a little more risk, and large ones wait longer. It applies to payments still being confirmed too."
            >
              <select id="finality" name="finality" defaultValue={verify.finality} className="input">
                <option value="fixed">The same for every order</option>
                <option value="size">By order size: sooner for small orders, longer for large ones</option>
              </select>
            </Field>
            <details className="text-sm text-ink-200">
              <summary className="cursor-pointer">Confirmations by network</summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-ink-400">
                    <tr>
                      <th className="py-1.5 pr-4 font-medium">Network</th>
                      <th className="py-1.5 pr-4 font-medium">Same for all</th>
                      {FINALITY_STEPS.map((s, i) => (
                        <th key={s.below} className="whitespace-nowrap py-1.5 pr-4 font-medium">
                          {Number.isFinite(s.below) ? `Under $${s.below.toLocaleString('en-US')}` : `$${FINALITY_STEPS[i - 1].below.toLocaleString('en-US')} and up`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ORBIT_NETWORKS.map((n) => (
                      <tr key={n.id} className="border-t border-white/5">
                        <td className="whitespace-nowrap py-1.5 pr-4 text-ink-100">{n.name}</td>
                        <td className="py-1.5 pr-4 tabular-nums">{n.confirmations}</td>
                        {FINALITY_STEPS.map((s) => (
                          <td key={s.below} className="py-1.5 pr-4 tabular-nums">
                            {s.needs[n.id]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <Field label="When a payment is verified" htmlFor="mode">
              <select id="mode" name="mode" defaultValue={verify.mode} className="input">
                <option value="auto">Mark the order paid and deliver it automatically</option>
                <option value="review">Mark it as verified, I confirm it myself</option>
              </select>
            </Field>
            {canEdit ? <SubmitButton>Save verification settings</SubmitButton> : null}
          </ActionForm>
        </Section>
        </div>
      </div>
    </>
  );
}
