import { request } from './providers';

/**
 * The price a quote is locked at: the median of independent sources, and only
 * when at least two of them agree. One wrong feed must not decide what a buyer
 * pays, so no agreement means no locked quote.
 */

export type SourcePrice = { source: string; price: number };
export type LockedPrice = { price: string; sources: SourcePrice[] };

const AGREE = 0.02;
const STABLE = new Set(['USDT', 'USDC']);
const GECKO: Record<string, string> = { TRX: 'tron', USDT: 'tether', USDC: 'usd-coin', BTC: 'bitcoin', LTC: 'litecoin', SOL: 'solana', ETH: 'ethereum', BNB: 'binancecoin', POL: 'polygon-ecosystem-token' };

/** Pure: the agreed price, or null. */
export function agreedPrice(coin: string, currency: string, all: SourcePrice[]): LockedPrice | null {
  const usable = all.filter((s) => Number.isFinite(s.price) && s.price > 0).sort((a, b) => a.price - b.price);
  if (usable.length < 2) return null;
  const mid = usable.length >> 1;
  const median = usable.length % 2 ? usable[mid].price : (usable[mid - 1].price + usable[mid].price) / 2;
  const sources = usable.filter((s) => Math.abs(s.price / median - 1) <= AGREE);
  if (sources.length < 2) return null;
  // A dollar coin is a dollar, unless the market clearly says otherwise.
  if (STABLE.has(coin) && currency === 'USD' && Math.abs(median - 1) <= 0.01) return { price: '1', sources };
  return { price: median.toFixed(10), sources };
}

async function json(url: string): Promise<any> {
  const res = await request(url, { signal: AbortSignal.timeout(4_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const cache = new Map<string, { at: number; value: LockedPrice }>();

export async function lockPrice(coin: string, currency: string): Promise<LockedPrice | null> {
  const cur = currency.trim().toUpperCase();
  const gecko = GECKO[coin];
  if (!gecko || !/^[A-Z]{3}$/.test(cur)) return null;
  const key = `${coin}:${cur}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.value;

  const low = cur.toLowerCase();
  const asks: [string, () => Promise<number>][] = [
    ['coinbase', async () => Number((await json(`https://api.coinbase.com/v2/exchange-rates?currency=${coin}`)).data.rates[cur])],
    [
      'kraken',
      async () => {
        const { result } = await json(`https://api.kraken.com/0/public/Ticker?pair=${coin === 'BTC' ? 'XBT' : coin}${cur}`);
        return Number((Object.values(result)[0] as { c: string[] }).c[0]);
      },
    ],
    ['coingecko', async () => Number((await json(`https://api.coingecko.com/api/v3/simple/price?ids=${gecko}&vs_currencies=${low}`))[gecko][low])],
  ];
  if (cur === 'USD' && !STABLE.has(coin)) {
    asks.push(['binance', async () => Number((await json(`https://api.binance.com/api/v3/ticker/price?symbol=${coin}USDT`)).price)]);
  }
  const answers = await Promise.all(asks.map(async ([source, ask]) => ({ source, price: await ask().catch(() => NaN) })));
  const value = agreedPrice(coin, cur, answers);
  if (value) cache.set(key, { at: Date.now(), value });
  return value;
}
