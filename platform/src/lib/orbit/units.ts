/** Money in whole units of a coin (bigint), never in floating point. */

export function toUnits(amount: string, decimals: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m || (m[2]?.length ?? 0) > decimals) throw new Error(`Not an amount with ${decimals} decimals: ${amount}`);
  return BigInt(m[1] + (m[2] ?? '').padEnd(decimals, '0'));
}

/** For reading: up to eight decimals, cut and never rounded up, with thousands separators. */
export function showUnits(units: bigint, decimals: number): string {
  const [whole, frac = ''] = fromUnits(units, decimals).split('.');
  const shown = frac.slice(0, 8).replace(/0+$/, '');
  if (units > 0n && whole === '0' && !shown) return 'less than 0.00000001';
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (shown ? `.${shown}` : '');
}

export function fromUnits(units: bigint, decimals: number): string {
  const s = units.toString().padStart(decimals + 1, '0');
  const frac = decimals ? s.slice(-decimals).replace(/0+$/, '') : '';
  return s.slice(0, s.length - decimals) + (frac ? `.${frac}` : '');
}

/**
 * What is added to tell two orders apart: `step` units, up to `spread` times.
 * At most 0.0999 USDT or USDC, 0.999 TRX, 300 satoshi, 0.000999 LTC or SOL,
 * 0.0000999 ETH or BNB, 0.0999 POL.
 * Unmatched payments under `dust` are spam and not worth showing anyone.
 */
export function amountRules(coin: string, decimals: number): { step: bigint; spread: number; dust: bigint } {
  const one = 10n ** BigInt(decimals);
  if (coin === 'BTC') return { step: 1n, spread: 300, dust: 1_000n };
  if (coin === 'LTC') return { step: 100n, spread: 999, dust: 500_000n };
  if (coin === 'SOL') return { step: one / 1_000_000n, spread: 999, dust: one / 200n };
  if (coin === 'ETH' || coin === 'BNB') return { step: one / 10_000_000n, spread: 999, dust: one / 5_000n };
  if (coin === 'TRX') return { step: one / 1_000n, spread: 999, dust: one / 2n };
  return { step: one / 10_000n, spread: 999, dust: one / 2n };
}

const SCALE = 12;

/** Units worth `fiatMinor` at `price` (one coin, in major units), rounded up to a step. */
export function unitsFor(fiatMinor: number, minorPerMajor: number, price: string, decimals: number, step: bigint): bigint {
  const p = toUnits(price, SCALE);
  if (p <= 0n || fiatMinor <= 0) throw new Error('Nothing to price');
  const top = BigInt(fiatMinor) * 10n ** BigInt(decimals + SCALE);
  const bottom = BigInt(minorPerMajor) * p;
  const raw = (top + bottom - 1n) / bottom;
  return ((raw + step - 1n) / step) * step;
}
