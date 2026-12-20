/**
 * What to do with a payment that is not the exact amount asked for. Pure, so
 * it is tested on its own. Everything is in whole units of the coin.
 */

/** How short a store may accept without asking, in hundredths of a percent. */
export const SHORT_CHOICES = [0, 50, 100, 200, 500] as const;
export const isShortChoice = (n: unknown): n is (typeof SHORT_CHOICES)[number] => SHORT_CHOICES.includes(n as never);
export const shortLabel = (bps: number) => (bps ? `${bps / 100}%` : 'nothing');

/**
 * Close enough to an amount asked for to be its payment, when nothing else
 * could be: from half of it up to one and a half times it. Further off, it may
 * be somebody else's money, so a person decides.
 */
export function nearAmount(asked: bigint, sent: bigint): boolean {
  return asked > 0n && sent * 2n >= asked && sent * 2n <= asked * 3n;
}

/** The least that pays an order of `target`, with `bps` accepted short. Rounded up. */
export function leastAccepted(target: bigint, bps: number): bigint {
  const keep = BigInt(10_000 - bps);
  return (target * keep + 9_999n) / 10_000n;
}

/** Together with what came before, does this payment pay the order, or only part of it? */
export function settleAmount(input: { target: bigint; before: bigint; sent: bigint; bps: number }): 'pay' | 'part' {
  return input.before + input.sent >= leastAccepted(input.target, input.bps) ? 'pay' : 'part';
}

/** What one transaction must carry for the order to be paid, given earlier parts. Never less than one unit. */
export function stillNeeded(target: bigint, before: bigint, bps: number): bigint {
  const need = leastAccepted(target, bps) - before;
  return need > 0n ? need : 1n;
}

/** More than asked by over half a percent: worth telling the merchant. */
export function overpaidBy(target: bigint, received: bigint): bigint {
  return received * 200n > target * 201n ? received - target : 0n;
}

/** Order value split over its payments by amount, adding up exactly. */
export function splitCents(cents: number, parts: bigint[]): number[] {
  const total = parts.reduce((a, b) => a + b, 0n);
  if (total <= 0n) return parts.map((_, i) => (i === parts.length - 1 ? cents : 0));
  let left = cents;
  return parts.map((p, i) => {
    if (i === parts.length - 1) return left;
    const share = Number((BigInt(cents) * p) / total);
    left -= share;
    return share;
  });
}
