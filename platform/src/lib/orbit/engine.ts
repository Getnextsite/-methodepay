import 'server-only';
import { Prisma, type CryptoPaymentSession, type CryptoTransfer } from '@prisma/client';
import { chainOf, normalizeCoin } from '../chain/networks';
import { checkOrderOnChain, storedCheck } from '../chain/reconcile';
import { parseChainVerify } from '../chain/settings';
import { firstPerNetwork } from '../crypto-catalog';
import { prisma } from '../db';
import { env } from '../env';
import { readConfig } from '../gateway/config';
import { loadMerchantContext } from '../gateway/context';
import { minorUnits } from '../money';
import { notifyMerchantAlert } from '../notifier';
import { lockPrice } from './prices';
import { orbitNetwork } from './registry';
import { GRACE_MS, slotOf } from './slots';
import { listTronIncoming } from './tron';
import { fromUnits, stepFor, unitsFor } from './units';

/**
 * Watching for payments, so a buyer does not have to report them. TRON first.
 *
 *   quote   the buyer picks a coin; the rate, address and a unique amount are
 *           locked in a session
 *   scan    read what arrived at the address since the last look
 *   match   an exact amount names the session; anything else is left for a
 *           person, never guessed
 *   settle  checkOrderOnChain verifies it like a pasted transaction ID, waits
 *           for confirmations and calls markPaid
 *
 * Every step can be repeated: scans overlap, rows are unique and a transaction
 * pays one order, so a crash or two workers at once change nothing.
 */

const NETWORK = 'tron';
const WATCH_MS = 24 * 3_600_000;
const OVERLAP_MS = 10 * 60_000;
/** Once no quote on it is fresh, an address is read about this often. */
const SLOW_MS = 25 * 60_000;
/**
 * When the worker should come back. Asking all day would keep a serverless
 * database awake, and paid for, with nothing to watch. A quote made meanwhile
 * is watched by the buyer's own page.
 */
const BUSY_WAIT_MS = 20_000;
const IDLE_WAIT_MS = 30 * 60_000;
const MAX_SESSIONS_PER_ORDER = 10;
/** Unmatched transfers below this are spam, which TRON is full of. */
const DUST_UNITS = 500_000n;

const payable = (status: string) => status === 'PENDING' || status === 'AWAITING_VERIFICATION';
const big = (d: Prisma.Decimal) => BigInt(d.toFixed(0));
const amountOf = (x: { units: Prisma.Decimal; decimals: number }) => fromUnits(big(x.units), x.decimals);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Can this coin and network be watched at all? */
export function watchable(coin: string, network: string): boolean {
  const net = orbitNetwork(NETWORK);
  const c = normalizeCoin(coin);
  return chainOf(coin, network) === NETWORK && (c === net.native.coin || net.tokens.some((t) => t.coin === c));
}

// ---------------------------------------------------------------- quote

export type Quote =
  | { state: 'open'; address: string; amount: string; coin: string; expiresAt: number }
  | { state: 'detected' }
  /** No locked quote: the page shows the ordinary instructions. */
  | { state: 'unavailable' };

const asQuote = (s: CryptoPaymentSession): Quote => ({
  state: 'open', address: s.address, amount: amountOf(s), coin: s.coin, expiresAt: s.expiresAt.getTime(),
});

export async function openSession(nonce: string, walletId: string): Promise<Quote> {
  const order = await prisma.order.findUnique({ where: { nonce } });
  if (!order || order.paymentMethod !== 'crypto' || !payable(order.status)) return { state: 'unavailable' };
  const ctx = await loadMerchantContext(order.accountId);
  const settings = parseChainVerify(ctx.notifications.chainVerify);
  if (!settings.enabled || !settings.watch) return { state: 'unavailable' };

  const ofOrder = { where: { orderId: order.id }, orderBy: { createdAt: 'desc' as const } };
  const sessions = await prisma.cryptoPaymentSession.findMany(ofOrder);
  if (sessions.some((s) => s.status === 'DETECTED' || s.status === 'CONFIRMED')) return { state: 'detected' };

  const wallet = ctx.wallets.find((w) => w.id === walletId);
  if (!wallet || !watchable(wallet.coin, wallet.network)) return { state: 'unavailable' };
  const coin = normalizeCoin(wallet.coin);

  // An open quote keeps its address and amount, whatever changed since.
  const findOpen = (all: CryptoPaymentSession[]) =>
    all.find((s) => s.coin === coin && s.status === 'OPEN' && s.fiatCents === order.amountCents && s.expiresAt.getTime() > Date.now() + 60_000);
  const open = findOpen(sessions);
  if (open) return asQuote(open);
  // Only an address this store is showing right now.
  const shown = firstPerNetwork(wallet.coin, ctx.wallets.filter((w) => w.coin === wallet.coin));
  if (!shown.some((w) => w.id === wallet.id) || sessions.length >= MAX_SESSIONS_PER_ORDER) return { state: 'unavailable' };

  const locked = await lockPrice(coin, order.currency);
  if (!locked) return { state: 'unavailable' };
  const net = orbitNetwork(NETWORK);
  const decimals = net.tokens.find((t) => t.coin === coin)?.decimals ?? net.native.decimals;
  const step = stepFor(coin);
  const base = unitsFor(order.amountCents, minorUnits(order.currency), locked.price, decimals, step);
  const config = readConfig(ctx.methods.find((m) => m.key === 'crypto') ?? null, 'crypto');
  const minutes = Math.min(60, Math.max(10, Number(config.timerMinutes) || 20));
  const now = Date.now();

  // The database refuses an amount already in use on this address.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const units = base + BigInt(1 + Math.floor(Math.random() * 999)) * step;
    try {
      const session = await prisma.$transaction(async (tx) => {
        // Two tabs, or a double click, must not show one buyer two amounts.
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR NO KEY UPDATE`;
        const meanwhile = findOpen(await tx.cryptoPaymentSession.findMany(ofOrder));
        if (meanwhile) return meanwhile;
        return tx.cryptoPaymentSession.create({
          data: {
            accountId: order.accountId,
            orderId: order.id,
            network: NETWORK,
            coin,
            address: wallet.address,
            units: units.toString(),
            decimals,
            fiatCents: order.amountCents,
            currency: order.currency,
            rate: locked.price,
            rateSources: locked.sources as unknown as Prisma.InputJsonArray,
            slot: slotOf(wallet.address, coin, units),
            expiresAt: new Date(now + minutes * 60_000),
            watchUntil: new Date(now + WATCH_MS),
          },
        });
      });
      return asQuote(session);
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') throw e;
    }
  }
  return { state: 'unavailable' };
}

// ---------------------------------------------------------------- scan

/** Read one address, unless someone else is reading it or did so moments ago. */
export async function scanAddress(address: string, minGapMs = 0): Promise<boolean> {
  const id = `${NETWORK}:${address}`;
  const now = new Date();
  await prisma.cryptoScanState.createMany({ data: [{ id }], skipDuplicates: true });
  const mine = await prisma.cryptoScanState.updateMany({
    where: {
      id,
      AND: [
        { OR: [{ busyUntil: null }, { busyUntil: { lt: now } }] },
        { OR: [{ lastRunAt: null }, { lastRunAt: { lte: new Date(now.getTime() - minGapMs) } }] },
      ],
    },
    data: { busyUntil: new Date(now.getTime() + 60_000), lastRunAt: now },
  });
  if (!mine.count) return false;

  try {
    const sessions = await prisma.cryptoPaymentSession.findMany({
      where: { network: NETWORK, address, status: 'OPEN', watchUntil: { gt: now } },
      orderBy: { createdAt: 'asc' },
      select: { accountId: true, coin: true, createdAt: true },
    });
    let scannedTo: Date | undefined;
    if (sessions.length) {
      const state = await prisma.cryptoScanState.findUniqueOrThrow({ where: { id } });
      const since = new Date(Math.max(sessions[0].createdAt.getTime() - 60_000, (state.scannedTo?.getTime() ?? 0) - OVERLAP_MS));
      scannedTo = now;
      for (const coin of new Set(sessions.map((s) => s.coin))) {
        const { items, complete } = await listTronIncoming(address, coin, since);
        if (!complete && items.length) {
          // More than one call may read: the next round goes on from here.
          const reached = new Date(items[items.length - 1].blockTime.getTime() + OVERLAP_MS);
          if (reached < scannedTo) scannedTo = reached;
        }
        const accountId = sessions.find((s) => s.coin === coin)!.accountId;
        await prisma.cryptoTransfer.createMany({
          data: items.map((t) => ({ ...t, accountId, network: NETWORK, units: t.units.toString(), dismissed: t.units < DUST_UNITS })),
          skipDuplicates: true,
        });
      }
      await matchTransfers(address);
    }
    await prisma.cryptoScanState.update({ where: { id }, data: { busyUntil: null, lastOkAt: new Date(), lastError: null, scannedTo } });
    return true;
  } catch (e) {
    await prisma.cryptoScanState.update({ where: { id }, data: { busyUntil: null, lastError: message(e) } });
    throw e;
  }
}

// ---------------------------------------------------------------- match

async function matchTransfers(address: string): Promise<void> {
  const loose = await prisma.cryptoTransfer.findMany({
    where: { network: NETWORK, to: address, sessionId: null, blockTime: { gte: new Date(Date.now() - WATCH_MS - 3_600_000) } },
    orderBy: { blockTime: 'asc' },
  });
  if (!loose.length) return;
  const sessions = await prisma.cryptoPaymentSession.findMany({
    where: { slot: { in: loose.map((t) => slotOf(address, t.coin, big(t.units))) } },
  });
  const bySlot = new Map(sessions.map((s) => [s.slot, s]));
  for (const t of loose) {
    const session = bySlot.get(slotOf(address, t.coin, big(t.units)));
    // Sent before the quote existed: the same amount by chance, not this buyer.
    if (!session || t.blockTime.getTime() < session.createdAt.getTime() - 60_000) continue;
    await assign(t, session);
  }
}

async function assign(t: CryptoTransfer, session: CryptoPaymentSession): Promise<void> {
  const problem = await prisma.$transaction(async (tx) => {
    // One decision at a time per order: two of its quotes can be paid together.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${session.orderId} FOR NO KEY UPDATE`;
    const took = await tx.cryptoPaymentSession.updateMany({ where: { id: session.id, status: 'OPEN' }, data: { status: 'DETECTED', slot: null } });
    if (!took.count) return null;
    await tx.cryptoTransfer.update({ where: { id: t.id }, data: { sessionId: session.id, accountId: session.accountId } });

    const order = await tx.order.findUniqueOrThrow({ where: { id: session.orderId } });
    const claim = await tx.cryptoTxClaim.findUnique({ where: { network_txid: { network: NETWORK, txid: t.txid } } });
    // The buyer pasted the transaction ID first: settling finishes it.
    if (claim?.orderId === order.id) return null;
    const other = await tx.cryptoPaymentSession.count({ where: { orderId: order.id, id: { not: session.id }, status: 'DETECTED' } });
    if (other) return 'This order received a second payment.';
    if (!payable(order.status)) return `A payment arrived, but the order was already ${order.status.toLowerCase()}.`;

    await tx.order.update({ where: { id: order.id }, data: { paymentReference: t.txid, status: 'AWAITING_VERIFICATION' } });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'payment_detected',
        actor: 'blockchain',
        note: `Payment seen on TRON: ${amountOf(t)} ${t.coin}. Waiting for confirmations.`,
        meta: { txid: t.txid, from: t.from, replacedReference: order.paymentReference },
      },
    });
    return null;
  });
  if (problem) await review(session.id, problem);
}

/** Hand it to a person, and tell the merchant once. */
async function review(sessionId: string, note: string): Promise<void> {
  const moved = await prisma.cryptoPaymentSession.updateMany({ where: { id: sessionId, status: 'DETECTED' }, data: { status: 'REVIEW', note } });
  if (!moved.count) return;
  const s = await prisma.cryptoPaymentSession.findUniqueOrThrow({ where: { id: sessionId }, include: { order: true, transfer: true } });
  await notifyMerchantAlert(
    await loadMerchantContext(s.accountId),
    `Crypto payment to check: order ${s.order.ref}`,
    [note, ...(s.transfer ? [`${amountOf(s.transfer)} ${s.transfer.coin} on TRON, transaction ${s.transfer.txid}`] : []), 'MethodePay has not marked the order paid because of it. Please decide.'],
    { href: `${env.appUrl}/dashboard/wallets`, label: 'See the payment' },
  ).catch(() => false);
}

// ---------------------------------------------------------------- settle

async function settle(sessionId: string): Promise<void> {
  const s = await prisma.cryptoPaymentSession.findUnique({ where: { id: sessionId }, include: { transfer: true } });
  if (!s || s.status !== 'DETECTED' || !s.transfer) return;
  const result = await checkOrderOnChain(s.orderId);
  const order = await prisma.order.findUniqueOrThrow({ where: { id: s.orderId }, select: { status: true } });
  const claim = await prisma.cryptoTxClaim.findUnique({ where: { network_txid: { network: NETWORK, txid: s.transfer.txid } } });
  if (claim?.orderId === s.orderId && (order.status === 'PAID' || result?.status === 'verified')) return confirm(s, s.transfer);
  if (!payable(order.status)) return review(s.id, `A payment arrived, but the order was already ${order.status.toLowerCase()}.`);
  if (!result) return review(s.id, 'Automatic checking was switched off before this payment was confirmed.');
  if (result.status === 'pending' || result.status === 'error') return;
  // A node can be a little behind. After an hour, the block was dropped.
  if (result.status === 'not_found' && Date.now() - s.updatedAt.getTime() < 3_600_000) return;
  await review(s.id, result.message);
}

async function confirm(s: CryptoPaymentSession, t: CryptoTransfer): Promise<void> {
  await prisma.$transaction([
    prisma.cryptoPaymentSession.updateMany({ where: { id: s.id, status: 'DETECTED' }, data: { status: 'CONFIRMED' } }),
    prisma.cryptoLedgerEntry.createMany({
      data: [
        {
          accountId: s.accountId, orderId: s.orderId, network: t.network, coin: t.coin, units: t.units, decimals: t.decimals,
          txid: t.txid, address: t.to, fiatCents: s.fiatCents, currency: s.currency, rate: s.rate, transferId: t.id,
        },
      ],
      skipDuplicates: true,
    }),
  ]);
}

// ---------------------------------------------------------------- who calls it

/** One round of work for the background worker. Safe to run twice at once. */
export async function tick(budgetMs = 45_000): Promise<{ watched: number; scanned: number; settled: number; errors: number; nextMs: number }> {
  const started = Date.now();
  await prisma.cryptoPaymentSession.updateMany({
    where: { status: 'OPEN', watchUntil: { lte: new Date(started) } },
    data: { status: 'EXPIRED', slot: null },
  });

  const open = await prisma.cryptoPaymentSession.findMany({
    where: { status: 'OPEN' },
    select: { address: true, expiresAt: true, order: { select: { status: true } } },
  });
  const hot = new Map<string, boolean>();
  for (const s of open) {
    const fresh = s.expiresAt.getTime() + GRACE_MS > started && payable(s.order.status);
    hot.set(s.address, (hot.get(s.address) ?? false) || fresh);
  }
  const states = await prisma.cryptoScanState.findMany({ where: { id: { in: [...hot.keys()].map((a) => `${NETWORK}:${a}`) } } });
  const lastRun = new Map(states.map((s) => [s.id, s.lastRunAt?.getTime() ?? 0]));
  const last = (a: string) => lastRun.get(`${NETWORK}:${a}`) ?? 0;
  // Longest unread first, so a busy day delays everyone a little and nobody for ever.
  const due = [...hot].filter(([a, isHot]) => isHot || started - last(a) > SLOW_MS).map(([a]) => a).sort((a, b) => last(a) - last(b));

  let scanned = 0;
  let settled = 0;
  let errors = 0;
  const attempt = async (what: string, work: () => Promise<unknown>) => {
    try {
      return await work();
    } catch (e) {
      errors += 1;
      console.error(`[orbit] ${what} failed: ${message(e)}`);
      return false;
    }
  };
  for (const address of due) {
    if (Date.now() - started > budgetMs) break;
    if (await attempt('scan', () => scanAddress(address))) scanned += 1;
    // Stay under the limit of the public source.
    if (!process.env.TRONGRID_API_KEY) await new Promise((r) => setTimeout(r, 400));
  }
  const detected = await prisma.cryptoPaymentSession.findMany({ where: { status: 'DETECTED' }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true } });
  for (const s of detected) {
    if (Date.now() - started > budgetMs + 10_000) break;
    if ((await attempt('settle', () => settle(s.id))) !== false) settled += 1;
  }
  const waiting = [...hot.values()].some(Boolean) || (await prisma.cryptoPaymentSession.count({ where: { status: 'DETECTED' } })) > 0;
  return { watched: hot.size, scanned, settled, errors, nextMs: waiting ? BUSY_WAIT_MS : IDLE_WAIT_MS };
}

export async function heartbeat(): Promise<void> {
  const lastOkAt = new Date();
  await prisma.cryptoScanState.upsert({ where: { id: 'worker' }, create: { id: 'worker', lastOkAt }, update: { lastOkAt } });
}

export type BuyerView = { state: 'none' | 'waiting' | 'detected' | 'review'; confirmations?: number; required?: number };

/**
 * The buyer's open page asks where the payment stands, and asking also looks
 * at the chain. So detection works even while the worker is stopped.
 */
export async function pokeOrder(orderId: string): Promise<BuyerView> {
  const mine = () => prisma.cryptoPaymentSession.findMany({ where: { orderId } });
  const sessions = await mine();
  if (!sessions.length) return { state: 'none' };
  const fresh = sessions.filter((s) => s.status === 'OPEN' && s.expiresAt.getTime() + GRACE_MS > Date.now());
  for (const address of new Set(fresh.map((s) => s.address))) await scanAddress(address, 15_000).catch(() => false);

  const check = async () => storedCheck((await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { meta: true } })).meta);
  const before = await check();
  if (!before || Date.now() - new Date(before.checkedAt).getTime() > 12_000) {
    for (const s of (await mine()).filter((x) => x.status === 'DETECTED')) await settle(s.id).catch(() => undefined);
  }
  const after = await mine();
  const has = (status: string) => after.some((s) => s.status === status);
  if (has('DETECTED') || has('CONFIRMED')) {
    const c = await check();
    return { state: 'detected', confirmations: c?.confirmations, required: c?.required };
  }
  return { state: has('REVIEW') ? 'review' : 'waiting' };
}

// ---------------------------------------------------------------- for the merchant

/** Payments a person has to look at, and when the worker was last seen. */
export async function paymentsToCheck(accountId: string) {
  const [reviews, loose, worker] = await Promise.all([
    prisma.cryptoPaymentSession.findMany({
      where: { accountId, status: 'REVIEW' },
      include: { order: { select: { id: true, ref: true } }, transfer: true },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    }),
    prisma.cryptoTransfer.findMany({ where: { accountId, sessionId: null, dismissed: false }, orderBy: { blockTime: 'desc' }, take: 20 }),
    prisma.cryptoScanState.findUnique({ where: { id: 'worker' } }),
  ]);
  const claims = await prisma.cryptoTxClaim.findMany({ where: { network: NETWORK, txid: { in: loose.map((t) => t.txid) } }, select: { txid: true } });
  const claimed = new Set(claims.map((c) => c.txid));
  const row = (t: CryptoTransfer) => ({ amount: `${amountOf(t)} ${t.coin}`, at: t.blockTime, url: orbitNetwork(NETWORK).explorerTx + t.txid });
  return {
    items: [
      ...reviews.flatMap((s) => (s.transfer ? [{ kind: 'review', id: s.id, note: s.note, order: s.order as { id: string; ref: string } | null, ...row(s.transfer) }] : [])),
      ...loose
        .filter((t) => !claimed.has(t.txid))
        .map((t) => ({ kind: 'unmatched', id: t.id, note: 'This amount matches no open order.', order: null, ...row(t) })),
    ],
    workerSeen: worker?.lastOkAt ?? null,
  };
}

export async function dismissPayment(accountId: string, kind: string, id: string): Promise<boolean> {
  const done =
    kind === 'review'
      ? await prisma.cryptoPaymentSession.updateMany({ where: { id, accountId, status: 'REVIEW' }, data: { status: 'CLOSED' } })
      : await prisma.cryptoTransfer.updateMany({ where: { id, accountId, sessionId: null }, data: { dismissed: true } });
  return done.count > 0;
}
