'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CopyButton } from './copy-button';

export type FaceToken = { coin: string; name: string; color: string; glyph: string; networks: string; amount: string | null; value: string | null };
export type ReceiveAddress = { coin: string; network: string; label: string; address: string; qr: string | null };

const DOTS = '••••••';
const PATHS = {
  receive: 'M12 4v12m0 0 5-5m-5 5-5-5M5 20h14',
  activity: 'M4 12h4l3-7 4 14 3-7h2',
  addresses: 'M4 7h16v12H4zM4 7l2-3h12l2 3M15 13h2',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
};

function Round({ icon, spin }: { icon: keyof typeof PATHS; spin?: boolean }) {
  return (
    <span className="grid h-11 w-11 place-items-center rounded-full bg-[#ffffff24] transition-colors group-hover:bg-[#ffffff3d]">
      <svg viewBox="0 0 24 24" aria-hidden className={`h-5 w-5 ${spin ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d={PATHS[icon]} />
      </svg>
    </span>
  );
}

export function WalletFace({
  total,
  atLeast,
  note,
  tokens,
  more,
  receive,
  startHidden,
}: {
  total: string | null;
  atLeast: boolean;
  note: string;
  tokens: FaceToken[];
  more: number;
  receive: ReceiveAddress[];
  startHidden: boolean;
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState(startHidden);
  const [tab, setTab] = useState<'tokens' | 'receive'>('tokens');
  const [picked, setPicked] = useState(0);
  const [refreshing, refresh] = useTransition();
  const to = receive[picked] ?? receive[0];
  const action = 'group flex w-[72px] flex-col items-center gap-1.5 text-xs font-medium text-[#fff]';

  return (
    <section aria-label="Wallet" className="card overflow-hidden lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex flex-col justify-between gap-6 bg-gradient-to-br from-[#0f3b33] to-[#1f8a62] p-6 text-[#fff]">
        <div>
          <div className="flex items-center gap-2 text-[13px] text-[#d5ebe1]">
            <h2>Wallet balance</h2>
            <button
              type="button"
              aria-pressed={hidden}
              aria-label={hidden ? 'Show balances' : 'Hide balances'}
              className="rounded-full p-1 hover:bg-[#ffffff24]"
              onClick={() => {
                document.cookie = `mp_hide_balance=${hidden ? 0 : 1}; path=/dashboard; max-age=31536000; samesite=lax`;
                setHidden(!hidden);
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
                <circle cx="12" cy="12" r="2.5" />
                {hidden ? <path d="M4 4l16 16" /> : null}
              </svg>
            </button>
          </div>
          {atLeast && total && !hidden ? <p className="mt-1 text-xs text-[#d5ebe1]">At least</p> : null}
          <p className={`mt-1 break-words font-semibold leading-tight tracking-tight tabular-nums ${(total ?? '').length > 13 ? 'text-[26px] sm:text-[30px]' : 'text-[32px] sm:text-[40px]'}`}>{hidden ? DOTS : (total ?? 'Not available')}</p>
          {note ? <p className="mt-2 text-xs text-[#d5ebe1]">{note}</p> : null}
        </div>
        <div className="-mx-2 flex flex-wrap gap-y-3">
          <button type="button" className={action} onClick={() => setTab('receive')}>
            <Round icon="receive" />
            Receive
          </button>
          <Link href="/dashboard/crypto" className={action}>
            <Round icon="activity" />
            Activity
          </Link>
          <Link href="/dashboard/wallets" className={action}>
            <Round icon="addresses" />
            Addresses
          </Link>
          <button type="button" className={action} disabled={refreshing} onClick={() => refresh(() => router.refresh())}>
            <Round icon="refresh" spin={refreshing} />
            Refresh
          </button>
        </div>
      </div>

      <div className="min-w-0 px-5 pb-4 pt-3">
        <div className="flex items-center gap-5 border-b border-ink-600 text-[13px] font-medium">
          {(['tokens', 'receive'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 py-2.5 ${tab === t ? 'border-mint text-white' : 'border-transparent text-ink-400 hover:text-white'}`}
            >
              {t === 'tokens' ? 'Coins' : 'Receive'}
            </button>
          ))}
          <Link href="/dashboard/balance" className="ml-auto text-mint hover:underline">
            {more ? `${more} more` : 'Details'}
          </Link>
        </div>

        {tab === 'tokens' ? (
          tokens.length ? (
            <ul className="divide-y divide-ink-600">
              {tokens.map((t) => (
                <li key={t.coin} className="flex items-center gap-3 py-3">
                  <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold text-[#fff]" style={{ background: t.color }}>
                    {t.glyph}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">{t.name}</span>
                    <span className="block truncate text-xs text-ink-400">{t.networks}</span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-sm font-semibold text-white">{hidden ? DOTS : (t.value ?? (t.amount ? 'No price' : 'Not available'))}</span>
                    <span className="block text-xs text-ink-400">{hidden ? DOTS : (t.amount ?? 'Could not be read')}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-sm text-ink-400">MethodePay cannot read balances on your networks yet. Check them in your own wallet app.</p>
          )
        ) : (
          <div className="py-4">
            <label className="block text-xs text-ink-400" htmlFor="wallet-receive">
              Coin and network
            </label>
            <select id="wallet-receive" className="input mt-1.5" value={picked} onChange={(e) => setPicked(Number(e.target.value))}>
              {receive.map((r, i) => (
                <option key={`${r.coin}:${r.network}:${r.address}`} value={i}>
                  {r.coin} · {r.network}
                  {r.label ? ` · ${r.label}` : ''}
                </option>
              ))}
            </select>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              {to.qr ? (
                // eslint-disable-next-line @next/next/no-img-element -- generated here, not a remote image
                <img src={to.qr} alt={`QR code of your ${to.coin} address`} width={132} height={132} className="rounded-xl border border-ink-600" />
              ) : null}
              <div className="min-w-0 flex-1 basis-48">
                <p className="break-all font-mono text-xs text-white">{to.address}</p>
                <div className="mt-2.5">
                  <CopyButton key={to.address} value={to.address} label="Copy address" />
                </div>
                <p className="mt-2.5 text-xs text-ink-400">
                  Send only {to.coin} on {to.network} here. Anything else may be lost.
                </p>
              </div>
            </div>
          </div>
        )}
        <p className="border-t border-ink-600 pt-3 text-xs text-ink-400">The coins are in your own wallet. To send them, use your wallet app, such as MetaMask or Trust Wallet.</p>
      </div>
    </section>
  );
}
