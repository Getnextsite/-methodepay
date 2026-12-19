/** Money in whole units of a coin (bigint), never in floating point. */

export function toUnits(amount: string, decimals: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m || (m[2]?.length ?? 0) > decimals) throw new Error(`Not an amount with ${decimals} decimals: ${amount}`);
  return BigInt(m[1] + (m[2] ?? '').padEnd(decimals, '0'));
}

export function fromUnits(units: bigint, decimals: number): string {
  const s = units.toString().padStart(decimals + 1, '0');
  const frac = decimals ? s.slice(-decimals).replace(/0+$/, '') : '';
  return s.slice(0, s.length - decimals) + (frac ? `.${frac}` : '');
}

/** Smallest amount added to tell two orders apart: $0.0001, or 0.001 TRX. */
const STEP: Record<string, bigint> = { USDT: 100n, USDC: 100n, TRX: 1_000n };
export const stepFor = (coin: string): bigint => STEP[coin] ?? 1n;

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
