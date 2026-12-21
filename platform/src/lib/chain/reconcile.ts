import 'server-only';
import type { Order } from '@prisma/client';
import { prisma } from '../db';
import { loadMerchantContext } from '../gateway/context';
import { readConfig } from '../gateway/config';
import { markPaid } from '../orders';
import { WATCHED } from '../orbit/scan';
import { GRACE_MS, shownTxid, slotOf } from '../orbit/slots';
import { leastAccepted, stillNeeded } from '../orbit/amounts';
import { partsOf } from '../orbit/parts';
import { cleanTxid, verifyPayment, type ChainId, type ChainResult, type ReceiveAddress } from './verify';
import { parseChainVerify } from './settings';

export { parseChainVerify, type ChainVerifySettings } from './settings';

/**
 * Automatic crypto verification, applied to orders.
 *
 * Settings live in NotificationSettings.chainVerify:
 *   enabled  check crypto payments on the blockchain at all (default on)
 *   mode     'auto'   mark the order paid once verified (delivery goes out)
 *            'review' record the verification; a human still confirms
 */
/** Rails a buyer pays by sending crypto to an address of the merchant's. */
export const CRYPTO_RAILS = new Set(['crypto', 'bc_paypal', 'bc_cashapp', 'finchpay_btc']);

export type StoredCheck = ChainResult & { checkedAt: string };

export function storedCheck(meta: unknown): StoredCheck | null {
  const o = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
  const c = o.chain;
  return c && typeof c === 'object' && !Array.isArray(c) ? (c as StoredCheck) : null;
}

/** Statuses worth looking at again later; the others are final. */
const RETRY = new Set(['pending', 'not_found', 'error']);

/**
 * Should a page view or the sweep re-check this order now? Only crypto
 * orders the buyer has reported, not too often, and not for ever.
 */
export function dueForCheck(order: Pick<Order, 'status' | 'paymentMethod' | 'paymentReference' | 'meta' | 'updatedAt'>): boolean {
  if (order.status !== 'AWAITING_VERIFICATION') return false;
  if (!order.paymentMethod || !CRYPTO_RAILS.has(order.paymentMethod)) return false;
  if (!order.paymentReference || !cleanTxid(order.paymentReference)) return false;
  const last = storedCheck(order.meta);
  if (!last) return true;
  if (!RETRY.has(last.status)) return false;
  const age = Date.now() - new Date(last.checkedAt).getTime();
  return age > 90_000 && Date.now() - order.updatedAt.getTime() < 7 * 86_400_000;
}

/**
 * Reserve a transaction for an order. The database allows one claim per
 * transaction, so of two orders checked at the same moment only one gets it.
 */
async function claimTx(network: string, txid: string, orderId: string): Promise<boolean> {
  await prisma.cryptoTxClaim.createMany({ data: [{ network, txid, orderId }], skipDuplicates: true });
  const claim = await prisma.cryptoTxClaim.findUnique({ where: { network_txid: { network, txid } } });
  return claim?.orderId === orderId;
}

/**
 * Anyone can read the blockchain and paste someone else's transaction ID. When
 * the exact amount was quoted to another order, it is that order's payment.
 */
async function paysAnotherOrder(orderId: string, txid: string, wallets: ReceiveAddress[], r: ChainResult): Promise<boolean> {
  const taken = await prisma.cryptoTransfer.findFirst({ where: { network: r.chain, txid, session: { orderId: { not: orderId } } }, select: { id: true } });
  if (taken) return true;
  if (!r.chain || !r.coin || !r.units) return false;
  const slots = wallets.map((w) => slotOf(r.chain!, w.address.trim(), r.coin!, r.units!));
  return (await prisma.cryptoPaymentSession.count({ where: { slot: { in: slots }, orderId: { not: orderId } } })) > 0;
}

/**
 * Check one order's transaction on the blockchain and act on the result.
 * Returns the result, or null when there is nothing to check.
 */
export async function checkOrderOnChain(orderId: string, actor = 'blockchain'): Promise<ChainResult | null> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || !order.paymentMethod || !CRYPTO_RAILS.has(order.paymentMethod)) return null;
  if (order.status !== 'AWAITING_VERIFICATION' && order.status !== 'PENDING') return null;

  const ctx = await loadMerchantContext(order.accountId);
  const settings = parseChainVerify(ctx.notifications.chainVerify);
  if (!settings.enabled) return null;

  // A payment ORBIT saw arrive counts before whatever the buyer typed.
  const seen = await prisma.cryptoPaymentSession.findFirst({
    where: { orderId: order.id, status: 'DETECTED' },
    include: { transfer: true },
    orderBy: { createdAt: 'desc' },
  });
  const txid = seen?.transfer?.txid ?? cleanTxid(order.paymentReference ?? '');
  if (!txid) return null;

  // The merchant's receive addresses for this rail.
  let wallets: ReceiveAddress[] = [];
  if (order.paymentMethod === 'crypto') {
    // Every address the buyer may have been shown: also hidden ones, and those
    // replaced or removed after this order was placed.
    wallets = await prisma.wallet.findMany({
      where: { accountId: order.accountId, OR: [{ retiredAt: null }, { retiredAt: { gt: order.createdAt } }] },
      select: { coin: true, network: true, address: true },
    });
  } else {
    const config = readConfig(ctx.methods.find((m) => m.key === order.paymentMethod) ?? null, order.paymentMethod);
    wallets = [
      {
        coin: String(config.coin ?? 'BTC'),
        network: String(config.network ?? 'Bitcoin'),
        address: String(config.wallet ?? ''),
      },
    ];
  }

  // One transaction pays for one order. Anyone can paste a famous TXID.
  const reused = await prisma.order.findFirst({
    where: {
      id: { not: order.id },
      status: 'PAID',
      OR: [{ txid: { in: [txid, `0x${txid}`] } }, { paymentReference: { in: [txid, `0x${txid}`] } }],
    },
    select: { id: true },
  });

  const used: ChainResult = { status: 'failed', message: 'This transaction has already been used to pay another order.', txid };
  const inTime = seen?.transfer && seen.transfer.blockTime.getTime() <= seen.expiresAt.getTime() + GRACE_MS;
  // Paid in parts: the rest was asked for in coins, at the rate of the first part.
  const parts = seen?.transfer ? await partsOf(order.id) : null;
  const locked = parts
    ? { coin: seen!.coin, units: stillNeeded(parts.target, parts.received, settings.shortBps) }
    : inTime
      ? { coin: seen.coin, units: leastAccepted(BigInt(seen.units.toFixed(0)), settings.shortBps) }
      : undefined;
  if (seen?.transfer) wallets = [{ coin: seen.coin, network: WATCHED[seen.network as ChainId].label, address: seen.address }];
  let result: ChainResult = reused ? used : await verifyPayment({ txid, wallets, order, locked, matched: Boolean(seen?.transfer), finality: settings.finality });
  // Every earlier part must be final too.
  for (const part of result.status === 'verified' && parts ? parts.sessions : []) {
    const check = await verifyPayment({ txid: part.transfer.txid, wallets, order, locked: { coin: part.coin, units: BigInt(part.transfer.units.toFixed(0)) }, matched: true, finality: settings.finality });
    if (check.status === 'verified') continue;
    const id = shownTxid(part.network, part.transfer.txid);
    result =
      check.status === 'pending' || check.status === 'error'
        ? { ...result, status: 'pending', message: `Payment found. An earlier part (${id}) is still being confirmed.` }
        : { status: 'failed', message: `An earlier part of this payment (${id}) does not count: ${check.message}`, txid };
    break;
  }
  if (result.status === 'verified' && !seen && (await paysAnotherOrder(order.id, txid, wallets, result))) result = used;
  if (result.status === 'verified' && result.chain && !(await claimTx(result.chain, txid, order.id))) result = used;

  const previous = storedCheck(order.meta);
  const meta = order.meta && typeof order.meta === 'object' && !Array.isArray(order.meta) ? (order.meta as Record<string, unknown>) : {};
  await prisma.order.update({
    where: { id: order.id },
    data: { meta: { ...meta, chain: { ...result, checkedAt: new Date().toISOString() } } as object },
  });

  // Log changes, not every poll.
  if (!previous || previous.status !== result.status) {
    await prisma.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'chain_check',
        actor,
        note: result.message,
        meta: { status: result.status, chain: result.chain ?? null, amount: result.amount ?? null, coin: result.coin ?? null },
      },
    });
  }

  if (result.status === 'verified' && settings.mode === 'auto') {
    await markPaid(order.id, {
      txid: result.chain ? shownTxid(result.chain, txid) : txid,
      actor: 'blockchain',
      note: `Paid automatically. ${result.message}`,
    });
  }
  return result;
}

/** Run a check, but give up waiting after `ms` so a page never hangs on it. */
export async function checkOrderOnChainWithin(orderId: string, ms: number): Promise<ChainResult | null> {
  return Promise.race([
    checkOrderOnChain(orderId).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

/** Re-check every reported crypto order still waiting. Used by the daily sweep. */
export async function sweepChainChecks(accountId?: string): Promise<{ checked: number; paid: number }> {
  const candidates = await prisma.order.findMany({
    where: {
      ...(accountId ? { accountId } : {}),
      status: 'AWAITING_VERIFICATION',
      paymentMethod: { in: [...CRYPTO_RAILS] },
      paymentReference: { not: null },
      updatedAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
    },
    select: { id: true, status: true, paymentMethod: true, paymentReference: true, meta: true, updatedAt: true },
    take: 200,
  });
  let checked = 0;
  let paid = 0;
  for (const order of candidates) {
    if (!dueForCheck(order)) continue;
    const result = await checkOrderOnChain(order.id).catch(() => null);
    checked += 1;
    if (result?.status === 'verified') paid += 1;
  }
  return { checked, paid };
}
