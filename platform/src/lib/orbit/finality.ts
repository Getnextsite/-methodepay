/**
 * How many confirmations a payment needs before its order counts as paid.
 *
 * A network can, rarely, drop its newest blocks and the payments in them. The
 * more blocks on top, the less likely, and the more an order is worth, the more
 * a buyer could gain by trying. A store may let that decide.
 *
 *   fixed   the registry's count, whatever the order is worth (default)
 *   size    fewer for small orders, more for large ones
 */
import type { ChainId } from '../chain/networks';
import { orbitNetwork } from './registry';

export type FinalityMode = 'fixed' | 'size';

/** Orders worth less than this many US dollars, then the count for each network. The last row has no limit. */
export const FINALITY_STEPS: { below: number; needs: Record<ChainId, number> }[] = [
  { below: 100, needs: { btc: 1, ltc: 1, eth: 3, bsc: 5, polygon: 10, tron: 10, solana: 32 } },
  // The registry's own counts.
  { below: 1_000, needs: { btc: 1, ltc: 2, eth: 6, bsc: 10, polygon: 30, tron: 19, solana: 32 } },
  { below: 10_000, needs: { btc: 3, ltc: 6, eth: 32, bsc: 15, polygon: 64, tron: 19, solana: 32 } },
  // Ethereum calls a block final after two epochs, at most 96 blocks. TRON does after 19, Solana after 32: more adds nothing.
  { below: Infinity, needs: { btc: 6, ltc: 12, eth: 96, bsc: 30, polygon: 128, tron: 19, solana: 32 } },
];

/** `usd` is what the order is worth; null when that cannot be worked out, which asks for the most. */
export function confirmationsNeeded(chain: ChainId, mode: FinalityMode, usd: number | null): number {
  if (mode !== 'size') return orbitNetwork(chain).confirmations;
  const step = usd === null || !Number.isFinite(usd) ? undefined : FINALITY_STEPS.find((s) => usd < s.below);
  return (step ?? FINALITY_STEPS[FINALITY_STEPS.length - 1]).needs[chain];
}
