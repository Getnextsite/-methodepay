import 'server-only';
import type { ChainId } from '../chain/networks';
import { prisma } from '../db';
import { ORBIT_NETWORKS, orbitNetwork } from './registry';

/**
 * The operator's switch for one network, for when its sources are down or
 * wrong. Paused, no new exact amount is quoted on it: buyers see the ordinary
 * address and paste their transaction ID. Quotes already shown are still
 * watched, matched and paid.
 *
 * Kept as "pause:<network>" in crypto_scan_states: `busyUntil` is when the
 * pause began, or null, and `lastError` who changed it last, and why.
 */

export type Pause = { since: Date; by: string; reason: string };

const idOf = (network: string) => `pause:${network}`;
const noteOf = (raw: string | null): { by: string; reason: string } => {
  try {
    const n = JSON.parse(raw ?? '{}');
    return { by: String(n.by ?? ''), reason: String(n.reason ?? '') };
  } catch {
    return { by: '', reason: '' };
  }
};

export async function networkPauses(): Promise<Map<ChainId, Pause>> {
  const rows = await prisma.cryptoScanState.findMany({ where: { id: { in: ORBIT_NETWORKS.map((n) => idOf(n.id)) }, busyUntil: { not: null } } });
  return new Map(rows.map((r) => [r.id.slice('pause:'.length) as ChainId, { since: r.busyUntil!, ...noteOf(r.lastError) }]));
}

export async function isPaused(network: ChainId): Promise<boolean> {
  return Boolean((await prisma.cryptoScanState.findUnique({ where: { id: idOf(network) }, select: { busyUntil: true } }))?.busyUntil);
}

/** False when it already was that way, or there is no such network. */
export async function setPaused(network: string, paused: boolean, by: string, reason = ''): Promise<boolean> {
  if (!ORBIT_NETWORKS.some((n) => n.id === network)) return false;
  const id = idOf(network);
  await prisma.cryptoScanState.createMany({ data: [{ id }], skipDuplicates: true });
  const { count } = await prisma.cryptoScanState.updateMany({
    where: { id, busyUntil: paused ? null : { not: null } },
    data: { busyUntil: paused ? new Date() : null, lastRunAt: new Date(), lastError: JSON.stringify({ by, reason: reason.slice(0, 300) }) },
  });
  if (count) console.warn(`[orbit] ${orbitNetwork(network as ChainId).name} ${paused ? 'paused' : 'resumed'} by ${by}`);
  return count > 0;
}
