'use client';

import { useEffect, useMemo, useState } from 'react';
import { CopyField } from './copy-field';

export type PickerNetwork = {
  walletId: string;
  id: string;
  label: string;
  hint: string;
  address: string;
  qr: string | null;
  /** Coin amount to send, already rounded up; null when no live price. */
  amount: string | null;
  autoVerified: boolean;
  /** The store looks for this payment by itself, so the amount must be exact. */
  watched: boolean;
};

type Quote = { state: 'open' | 'detected' | 'unavailable'; address?: string; amount?: string; expiresAt?: number; qr?: string | null };
type Watch = {
  state: string;
  confirmations?: number;
  required?: number;
  /** Part paid: what arrived, and where the rest goes. */
  received?: string;
  amount?: string;
  coin?: string;
  network?: string;
  address?: string;
  expiresAt?: number;
  qr?: string | null;
};

export type PickerCoin = {
  symbol: string;
  name: string;
  color: string;
  glyph: string;
  networks: PickerNetwork[];
};

/**
 * Pay with crypto, one decision at a time: coin, then network, then a single
 * payment card with the QR, the exact amount and the address. Showing every
 * wallet at once (the old screen) made buyers scroll past five QR codes and
 * guess which one was theirs, which is how funds end up on the wrong chain.
 */
export function CryptoPicker({
  nonce,
  coins,
  fiatAmount,
  quoteExpiresAt,
  instructionsHtml,
}: {
  nonce: string;
  coins: PickerCoin[];
  fiatAmount: string;
  quoteExpiresAt: number | null;
  instructionsHtml: string | null;
}) {
  const [coinIndex, setCoinIndex] = useState(0);
  const [netIndex, setNetIndex] = useState(0);
  const coin = coins[coinIndex] ?? coins[0];
  const picked = coin.networks[netIndex] ?? coin.networks[0];
  const { quote, watch, refresh } = useWatchedPayment(nonce, picked);
  // With a locked quote, its own address and amount are shown instead of the page's.
  const locked = picked.watched && quote?.state === 'open';
  const net = locked ? { ...picked, address: quote.address!, amount: quote.amount!, qr: quote.qr ?? picked.qr } : picked;
  const loading = picked.watched && !quote;

  function pickCoin(i: number) {
    setCoinIndex(i);
    setNetIndex(0);
  }

  // Arrow keys move between tabs, as a tab list should.
  function onTabKey(event: React.KeyboardEvent, count: number, current: number, select: (i: number) => void, group: string) {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (current + delta + count) % count;
    select(next);
    document.getElementById(`${group}-${next}`)?.focus();
  }

  const partial = watch?.state === 'partial' ? watch : null;
  const remaining = useCountdown(partial ? partial.expiresAt! : locked ? quote.expiresAt! : quoteExpiresAt);
  const expired = remaining !== null && remaining <= 0;

  if (watch?.state === 'detected' || quote?.state === 'detected') {
    return (
      <div className="mp-warn" role="status" aria-live="polite">
        <strong>We have seen your payment.</strong>{' '}
        {watch?.required
          ? `The network has confirmed it ${Math.min(watch.confirmations ?? 0, watch.required)} of ${watch.required} times.`
          : 'The network is confirming it.'}{' '}
        This takes from a minute to about an hour, depending on the network and the amount, and the page updates by itself. Do not send it again.
      </div>
    );
  }
  if (partial) {
    return (
      <div className="mp-crypto">
        <div className="mp-warn" role="status" aria-live="polite">
          <strong>
            We received {partial.received} {partial.coin}, which is not the full amount.
          </strong>{' '}
          Send the rest below to the same address, on {partial.network}. Your order is kept and nothing is lost.
        </div>
        <div className="mp-paybox">
          <div className="mp-paybox-qr">
            {partial.qr ? (
              // eslint-disable-next-line @next/next/no-img-element -- generated data URL
              <img src={partial.qr} alt={`QR code of the ${partial.coin} address on ${partial.network}`} width={168} height={168} />
            ) : (
              <div className="mp-paybox-noqr">No QR</div>
            )}
            <span className="mp-fine">Scan with your wallet app</span>
          </div>
          <div className="mp-paybox-info">
            <p className="mp-eyebrow">Still to send</p>
            <p className="mp-paybox-amount">
              {partial.amount} <span>{partial.coin}</span>
            </p>
            <p className="mp-fine">
              Send exactly this amount
              {remaining !== null && remaining > 0 ? (
                <>
                  {' '}
                  within <strong className="mp-tabular">{formatClock(remaining)}</strong>
                </>
              ) : null}
              . If your exchange takes a fee from what you send, add it on top.
            </p>
            <CopyField label={`Amount in ${partial.coin}`} value={partial.amount!} />
            <CopyField label={`${partial.coin} address · ${partial.network}`} value={partial.address!} />
          </div>
        </div>
      </div>
    );
  }
  if (watch?.state === 'review') {
    return (
      <div className="mp-warn" role="status">
        <strong>A payment arrived and the seller has to check it.</strong> They have been told. Do not send it again; contact them if you do not hear back.
      </div>
    );
  }

  return (
    <div className="mp-crypto">
      {/* ------------------------------------------------ 1. coin */}
      <div className="mp-crypto-step">
        <p className="mp-crypto-h">
          <span className="mp-crypto-n" aria-hidden>
            1
          </span>
          Choose a coin
        </p>
        <div className="mp-coins" role="tablist" aria-label="Coin">
          {coins.map((c, i) => (
            <button
              key={c.symbol}
              id={`coin-${i}`}
              type="button"
              role="tab"
              aria-selected={i === coinIndex}
              tabIndex={i === coinIndex ? 0 : -1}
              className="mp-coin"
              onClick={() => pickCoin(i)}
              onKeyDown={(e) => onTabKey(e, coins.length, coinIndex, pickCoin, 'coin')}
            >
              <span className="mp-coin-badge" style={{ background: c.color }} aria-hidden>
                {c.glyph}
              </span>
              <span className="mp-coin-text">
                <strong>{c.symbol}</strong>
                <span>{c.name}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* ------------------------------------------------ 2. network */}
      <div className="mp-crypto-step">
        <p className="mp-crypto-h">
          <span className="mp-crypto-n" aria-hidden>
            2
          </span>
          {coin.networks.length > 1 ? 'Choose the network' : 'Network'}
        </p>
        {coin.networks.length > 1 ? (
          <div className="mp-nets" role="tablist" aria-label={`${coin.symbol} network`}>
            {coin.networks.map((n, i) => (
              <button
                key={n.walletId}
                id={`net-${i}`}
                type="button"
                role="tab"
                aria-selected={i === netIndex}
                tabIndex={i === netIndex ? 0 : -1}
                className="mp-net"
                onClick={() => setNetIndex(i)}
                onKeyDown={(e) => onTabKey(e, coin.networks.length, netIndex, setNetIndex, 'net')}
              >
                <strong>{n.label}</strong>
                <span>{n.hint}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="mp-net mp-net--static">
            <strong>{net.label}</strong>
            <span>{net.hint}</span>
          </div>
        )}
        <p className="mp-fine" style={{ marginTop: 8 }}>
          Pick the same network in the wallet or exchange you send from.
        </p>
      </div>

      {/* ------------------------------------------------ 3. pay */}
      <div className="mp-crypto-step" role="tabpanel" aria-label={`Pay with ${coin.symbol} on ${net.label}`}>
        <p className="mp-crypto-h">
          <span className="mp-crypto-n" aria-hidden>
            3
          </span>
          Send the payment
        </p>

        {loading ? (
          <p className="mp-fine" role="status">
            Getting your exact amount…
          </p>
        ) : null}
        <div className="mp-paybox" hidden={loading} style={loading ? { display: 'none' } : undefined}>
          <div className="mp-paybox-qr">
            {net.qr ? (
              // eslint-disable-next-line @next/next/no-img-element -- generated data URL
              <img src={net.qr} alt={`QR code of the ${coin.symbol} address on ${net.label}`} width={168} height={168} />
            ) : (
              <div className="mp-paybox-noqr">No QR</div>
            )}
            <span className="mp-fine">Scan with your wallet app</span>
          </div>

          <div className="mp-paybox-info">
            <p className="mp-eyebrow">Amount to send</p>
            {net.amount && !expired ? (
              <>
                <p className="mp-paybox-amount">
                  {net.amount} <span>{coin.symbol}</span>
                </p>
                <p className="mp-fine">
                  ≈ {fiatAmount}
                  {remaining !== null ? (
                    <>
                      {' '}
                      · rate held for <strong className="mp-tabular">{formatClock(remaining)}</strong>
                    </>
                  ) : null}
                </p>
                <CopyField label={`Amount in ${coin.symbol}`} value={net.amount} />
              </>
            ) : net.amount && expired ? (
              <>
                <p className="mp-paybox-amount mp-paybox-amount--muted">
                  {fiatAmount} <span>in {coin.symbol}</span>
                </p>
                <p className="mp-fine">
                  The rate has expired.{' '}
                  <button type="button" className="mp-linkbtn" onClick={() => (locked ? refresh() : window.location.reload())}>
                    Get a fresh rate
                  </button>
                </p>
              </>
            ) : (
              <>
                <p className="mp-paybox-amount">
                  {fiatAmount} <span>worth of {coin.symbol}</span>
                </p>
                <p className="mp-fine">Use the rate shown by your wallet or exchange when you send.</p>
              </>
            )}

            <CopyField label={`${coin.symbol} address · ${net.label}`} value={net.address} />

            <p className={`mp-verify ${net.autoVerified ? 'mp-verify--auto' : ''}`}>
              {locked
                ? 'We are watching for your payment. Keep this page open, or come back later: no transaction ID needed.'
                : net.autoVerified
                ? 'Confirmed automatically on the blockchain once you submit the transaction ID.'
                : 'The seller checks this payment by hand once you submit the transaction ID.'}
            </p>
          </div>
        </div>

        <div className="mp-warn" role="note">
          <strong>
            Send only {coin.symbol} on {net.label} to this address.
          </strong>{' '}
          Another coin or another network cannot be recovered, by the seller or by anyone else.
          {locked ? ' Send the exact amount, to the last digit: it is how your payment is recognised.' : ''}
        </div>
      </div>

      {/* ------------------------------------------------ help */}
      <div className="mp-acc">
        <details>
          <summary>How to pay, step by step</summary>
          <ol className="mp-acc-steps">
            <li>Open your wallet or exchange and choose Send or Withdraw.</li>
            <li>
              Pick <strong>{coin.symbol}</strong> and the <strong>{net.label}</strong> network.
            </li>
            <li>Scan the QR code or paste the address. Check the first and last characters match.</li>
            <li>
              Enter{' '}
              {net.amount ? (
                <>
                  <strong>
                    {net.amount} {coin.symbol}
                  </strong>
                </>
              ) : (
                <>the {coin.symbol} amount worth {fiatAmount}</>
              )}{' '}
              and send.
            </li>
            <li>
              {locked ? 'Wait here. This page changes when your payment arrives.' : 'Copy the transaction ID (TXID or hash) and paste it below.'}
            </li>
          </ol>
        </details>
        <details>
          <summary>Paying from an exchange (Binance, Coinbase, Bybit…)</summary>
          <div className="mp-acc-body">
            <p>
              Exchanges take a withdrawal fee from the amount you enter. Add the fee on top so the full amount arrives;
              a short payment cannot be confirmed automatically.
            </p>
            <p>
              The transaction ID is in your withdrawal history, usually under <em>TxID</em> or <em>Hash</em>. It can
              take a few minutes to appear.
            </p>
          </div>
        </details>
        {instructionsHtml ? (
          <details>
            <summary>Notes from the seller</summary>
            <div className="mp-acc-body" dangerouslySetInnerHTML={{ __html: instructionsHtml }} />
          </details>
        ) : null}
      </div>
    </div>
  );
}

/**
 * For a network the store watches: lock this buyer's quote, then ask every few
 * seconds whether it was paid. If no quote can be locked, the page behaves as
 * it does for any other network.
 */
function useWatchedPayment(nonce: string, net: PickerNetwork) {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [round, setRound] = useState(0);
  const [watch, setWatch] = useState<Watch | null>(null);
  const quote = quotes[net.walletId];

  useEffect(() => {
    if (!net.watched) return;
    let current = true;
    fetch(`/api/pay/${nonce}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletId: net.walletId }),
      signal: AbortSignal.timeout(15_000),
    })
      .then((r) => (r.ok ? (r.json() as Promise<Quote>) : { state: 'unavailable' as const }))
      .catch(() => ({ state: 'unavailable' as const }))
      .then((q) => {
        if (current) setQuotes((all) => ({ ...all, [net.walletId]: q }));
      });
    return () => {
      current = false;
    };
  }, [nonce, net.walletId, net.watched, round]);

  // Any quote of this order may be the one that gets paid, so this goes on
  // after the buyer looks at another coin.
  const watching = Object.values(quotes).some((q) => q.state !== 'unavailable');
  useEffect(() => {
    if (!watching) return;
    let busy = false;
    const ask = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const r = await fetch(`/api/pay/${nonce}/status`, { cache: 'no-store' });
        if (r.ok) {
          const s = (await r.json()) as { payment_status: string; crypto?: Watch };
          if (s.payment_status === 'PAID') window.location.assign(`/o/${nonce}`);
          else if (s.crypto) setWatch(s.crypto);
        }
      } catch {
        // The next round asks again.
      }
      busy = false;
    };
    ask();
    const id = window.setInterval(ask, 8_000);
    document.addEventListener('visibilitychange', ask);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [nonce, watching]);

  const refresh = () => {
    setQuotes(({ [net.walletId]: _old, ...rest }) => rest);
    setRound((n) => n + 1);
  };
  return { quote, watch, refresh };
}

function useCountdown(until: number | null): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (until === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [until]);
  return useMemo(() => (until === null || now === null ? null : Math.max(0, Math.floor((until - now) / 1000))), [until, now]);
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
