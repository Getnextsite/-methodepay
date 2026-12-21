import 'server-only';
import { Prisma, type CryptoPaymentSession, type CryptoTransfer } from '@prisma/client';
import { chainOf, normalizeCoin, type ChainId } from '../chain/networks';
import { checkOrderOnChain, storedCheck } from '../chain/reconcile';
import { parseChainVerify } from '../chain/settings';
import { firstPerNetwork } from '../crypto-catalog';
import { prisma } from '../db';
import { env } from '../env';
import { readConfig } from '../gateway/config';
import { loadMerchantContext } from '../gateway/context';
import { minorUnits } from '../money';
import { notifyMerchantAlert } from '../notifier';
import { canonicalAddress } from './address';
import { lockPrice } from './prices';
import { orbitNetwork } from './registry';
import { isPaused } from './pause';
import { WATCHED, listIncoming, watchesCoin } from './scan';
import { GRACE_MS, shownTxid, slotOf } from './slots';
import { amountRules, fromUnits, unitsFor } from './units';
import { nearAmount, overpaidBy, settleAmount, shortLabel, splitCents } from './amounts';
import { partsOf } from './parts';
import { emitCryptoEvent } from './api';

/**
 * Watching for payments, so a buyer does not have to report them. What can be
 * watched, and how it is read, is in scan.ts.
 *
 *   quote   the buyer picks a coin; the rate, address and a unique amount are
 *           locked in a session
 *   scan    read what arrived at the address since the last look
 *   match   an exact amount names the session. A near amount names it only
 *           when no other quote could be meant; a short one asks the buyer
 *           for the rest. Anything else is left for a person, never guessed
 *   settle  checkOrderOnChain verifies it like a pasted transaction ID, waits
 *           for confirmations and calls markPaid
 *
 * Every step can be repeated: scans overlap, rows are unique and a transaction
 * pays one order, so a crash or two workers at once change nothing.
 */

const WATCH_MS = 24 * 3_600_000;
/** Once no quote on it is fresh, an address is read about this often. */
const SLOW_MS = 25 * 60_000;
/**
 * When the worker should come back. Asking all day would keep a serverless
 * database awake, and paid for, with nothing to watch. A quote made meanwhile
 * is watched by the buyer's own page.
 */
const BUSY_WAIT_MS = 20_000;
const IDLE_WAIT_MS = 30 * 60_000;
/** A round that ran out of time goes on almost at once. */
const MORE_WAIT_MS = 5_000;
/** Between two addresses read one after the other, to stay under the limits of the public sources. */
const PACE_MS = 400;
/** How much is read at once on one network. Its nodes carry more on Ethereum-type networks. */
const widthOf = (network: string) => (['eth', 'bsc', 'polygon'].includes(network) ? 3 : 1);
/** A payment stuck longer than this (a Bitcoin fee too low) is checked at a slower pace. */
const STUCK_MS = 3 * 3_600_000;
const STUCK_PACE_MS = 10 * 60_000;
const MAX_SESSIONS_PER_ORDER = 10;
const UTXO = ['btc', 'ltc'];

const payable = (status: string) => status === 'PENDING' || status === 'AWAITING_VERIFICATION';
const big = (d: Prisma.Decimal) => BigInt(d.toFixed(0));
const amountOf = (x: { units: Prisma.Decimal; decimals: number }) => fromUnits(big(x.units), x.decimals);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

const netName = (network: string) => orbitNetwork(network as ChainId).name;
const scanId = (network: string, address: string) => `${network}:${address}`;

/** Can this coin and network be watched at all? */
export function watchable(coin: string, network: string): boolean {
  const chain = chainOf(coin, network);
  return chain !== null && watchesCoin(chain, normalizeCoin(coin));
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
  // Part paid: whatever coin is picked, the rest is asked for where the first part went.
  if (sessions.some((s) => s.status === 'PARTIAL')) {
    const rest = await openTopUp(order.id);
    return rest ? asQuote(rest) : { state: 'unavailable' };
  }

  const wallet = ctx.wallets.find((w) => w.id === walletId);
  const network = wallet && watchable(wallet.coin, wallet.network) ? chainOf(wallet.coin, wallet.network) : null;
  if (!wallet || !network) return { state: 'unavailable' };
  const address = canonicalAddress(wallet.address);
  // Explorers list an old-style "3…" Litecoin address under its newer "M…" spelling.
  if (network === 'ltc' && address.startsWith('3')) return { state: 'unavailable' };
  const coin = normalizeCoin(wallet.coin);

  // An open quote keeps its address and amount, whatever changed since.
  const findOpen = (all: CryptoPaymentSession[]) =>
    all.find((s) => s.network === network && s.coin === coin && s.status === 'OPEN' && s.fiatCents === order.amountCents && s.expiresAt.getTime() > Date.now() + 60_000);
  const open = findOpen(sessions);
  if (open) return asQuote(open);
  // Only an address this store is showing right now.
  const shown = firstPerNetwork(wallet.coin, ctx.wallets.filter((w) => w.coin === wallet.coin));
  if (!shown.some((w) => w.id === wallet.id) || sessions.length >= MAX_SESSIONS_PER_ORDER) return { state: 'unavailable' };

  // The operator's switch. Quotes given before it are still honoured.
  if (await isPaused(network)) return { state: 'unavailable' };
  const locked = await lockPrice(coin, order.currency);
  if (!locked) return { state: 'unavailable' };
  const net = orbitNetwork(network);
  const decimals = net.tokens.find((t) => t.coin === coin)?.decimals ?? net.native.decimals;
  const { step, spread } = amountRules(coin, decimals);
  const base = unitsFor(order.amountCents, minorUnits(order.currency), locked.price, decimals, step);
  const session = await createQuote(order.id, findOpen, base, step, spread, {
    accountId: order.accountId,
    network,
    coin,
    address,
    decimals,
    fiatCents: order.amountCents,
    currency: order.currency,
    rate: locked.price,
    rateSources: locked.sources as unknown as Prisma.InputJsonArray,
    minutes: timerMinutes(ctx),
  });
  return session ? asQuote(session) : { state: 'unavailable' };
}

const timerMinutes = (ctx: Awaited<ReturnType<typeof loadMerchantContext>>) =>
  Math.min(60, Math.max(10, Number(readConfig(ctx.methods.find((m) => m.key === 'crypto') ?? null, 'crypto').timerMinutes) || 20));

type QuoteData = Omit<Prisma.CryptoPaymentSessionUncheckedCreateInput, 'orderId' | 'units' | 'slot' | 'expiresAt' | 'watchUntil'> & {
  network: ChainId; coin: string; address: string; minutes: number;
};

/** Lock a unique amount on the address. The database refuses one already in use. */
async function createQuote(
  orderId: string,
  findOpen: (all: CryptoPaymentSession[]) => CryptoPaymentSession | undefined,
  base: bigint,
  step: bigint,
  spread: number,
  { minutes, ...data }: QuoteData,
): Promise<CryptoPaymentSession | null> {
  const now = Date.now();
  for (let attempt = 0; attempt < 12; attempt += 1) {
    let units: bigint | undefined = base + BigInt(1 + Math.floor(Math.random() * spread)) * step;
    // A crowded address: stop guessing and pick one of the amounts still free.
    if (attempt >= 2) units = await freeAmount(data, base, step, spread);
    if (units === undefined) return null;
    const asked = units;
    try {
      return await prisma.$transaction(async (tx) => {
        // Two tabs, or a double click, must not show one buyer two amounts.
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR NO KEY UPDATE`;
        const meanwhile = findOpen(await tx.cryptoPaymentSession.findMany({ where: { orderId }, orderBy: { createdAt: 'desc' } }));
        if (meanwhile) return meanwhile;
        return tx.cryptoPaymentSession.create({
          data: {
            ...data,
            orderId,
            units: asked.toString(),
            slot: slotOf(data.network, data.address, data.coin, asked),
            expiresAt: new Date(now + minutes * 60_000),
            watchUntil: new Date(now + WATCH_MS),
          },
        });
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') throw e;
    }
  }
  return null;
}

/** One of the amounts nobody is using on this address, or none. */
async function freeAmount(q: { network: string; address: string; coin: string }, base: bigint, step: bigint, spread: number): Promise<bigint | undefined> {
  const all = Array.from({ length: spread }, (_, i) => base + BigInt(i + 1) * step);
  const slot = (units: bigint) => slotOf(q.network, q.address, q.coin, units);
  const taken = new Set((await prisma.cryptoPaymentSession.findMany({ where: { slot: { in: all.map(slot) } }, select: { slot: true } })).map((s) => s.slot));
  const free = all.filter((units) => !taken.has(slot(units)));
  return free[Math.floor(Math.random() * free.length)];
}

/**
 * The quote for the rest of an order paid in part: same coin, network,
 * address and rate as the first part. Null once there is nothing to ask for.
 */
export async function openTopUp(orderId: string): Promise<CryptoPaymentSession | null> {
  const parts = await partsOf(orderId);
  if (!parts || parts.received >= parts.target) return null;
  const last = parts.sessions[parts.sessions.length - 1];
  if (Date.now() - last.updatedAt.getTime() > WATCH_MS) return null;
  const first = parts.sessions[0];
  const all = await prisma.cryptoPaymentSession.findMany({ where: { orderId }, orderBy: { createdAt: 'desc' } });
  if (all.some((s) => s.status === 'DETECTED' || s.status === 'CONFIRMED')) return null;
  const findOpen = (list: CryptoPaymentSession[]) =>
    list.find((s) => s.status === 'OPEN' && s.network === first.network && s.coin === first.coin && s.address === first.address && s.expiresAt.getTime() > Date.now() + 60_000);
  const open = findOpen(all);
  if (open) return open;
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  if (!payable(order.status) || all.length >= MAX_SESSIONS_PER_ORDER) return null;
  const { step, spread } = amountRules(first.coin, first.decimals);
  const rest = parts.target - parts.received;
  return createQuote(orderId, findOpen, ((rest + step - 1n) / step) * step, step, spread, {
    accountId: first.accountId,
    network: first.network as ChainId,
    coin: first.coin,
    address: first.address,
    decimals: first.decimals,
    fiatCents: first.fiatCents,
    currency: first.currency,
    rate: first.rate,
    rateSources: first.rateSources as Prisma.InputJsonArray,
    minutes: timerMinutes(await loadMerchantContext(order.accountId)),
  });
}

// ---------------------------------------------------------------- scan

/** Read one address, unless someone else is reading it or did so moments ago. */
export async function scanAddress(network: ChainId, address: string, minGapMs = 0): Promise<boolean> {
  const id = scanId(network, address);
  const rules = WATCHED[network];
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
      // A Bitcoin payment can be replaced by one with a higher fee while it waits.
      where: { network, address, status: { in: UTXO.includes(network) ? ['OPEN', 'DETECTED'] : ['OPEN'] }, watchUntil: { gt: now } },
      orderBy: { createdAt: 'asc' },
      select: { accountId: true, coin: true, createdAt: true },
    });
    let scannedTo: Date | undefined;
    if (sessions.length) {
      const state = await prisma.cryptoScanState.findUniqueOrThrow({ where: { id } });
      const since = new Date(Math.max(sessions[0].createdAt.getTime() - rules.skewMs, (state.scannedTo?.getTime() ?? 0) - rules.overlapMs));
      const { items, reached } = await listIncoming(network, address, [...new Set(sessions.map((s) => s.coin))], since);
      // More than one look may read: the next one goes on from where this stopped.
      scannedTo = reached ? new Date(Math.min(now.getTime(), reached.getTime() + rules.overlapMs)) : now;
      await prisma.cryptoTransfer.createMany({
        data: items.map((t) => ({
          ...t,
          network,
          accountId: sessions.find((s) => s.coin === t.coin)!.accountId,
          units: t.units.toString(),
          dismissed: t.units < amountRules(t.coin, t.decimals).dust,
        })),
        skipDuplicates: true,
      });
      await matchTransfers(network, address);
    }
    await prisma.cryptoScanState.update({ where: { id }, data: { busyUntil: null, lastOkAt: new Date(), lastError: null, scannedTo } });
    return true;
  } catch (e) {
    await prisma.cryptoScanState.update({ where: { id }, data: { busyUntil: null, lastError: message(e) } });
    throw e;
  }
}

// ---------------------------------------------------------------- match

async function matchTransfers(network: ChainId, address: string): Promise<void> {
  const loose = await prisma.cryptoTransfer.findMany({
    where: { network, to: address, sessionId: null, blockTime: { gte: new Date(Date.now() - WATCH_MS - 3_600_000) } },
    orderBy: { blockTime: 'asc' },
  });
  if (!loose.length) return;
  const sessions = await prisma.cryptoPaymentSession.findMany({
    where: { slot: { in: loose.map((t) => slotOf(network, address, t.coin, big(t.units))) } },
  });
  const bySlot = new Map(sessions.map((s) => [s.slot, s]));
  const rest: CryptoTransfer[] = [];
  for (const t of loose) {
    const session = bySlot.get(slotOf(network, address, t.coin, big(t.units)));
    // Sent before the quote existed: the same amount by chance, not this buyer.
    if (!session || t.createdAt < session.createdAt || t.blockTime.getTime() < session.createdAt.getTime() - WATCHED[network].skewMs) {
      if (!t.dismissed) rest.push(t);
      continue;
    }
    await assign(t, session);
  }
  if (rest.length) await matchNear(network, address, rest);
}

/**
 * Not the exact amount. It belongs to a quote only if that is the one quote it
 * could be for: near its amount, sent while it was shown, and no other quote
 * on this address, paid or not, near enough to be meant instead.
 */
async function matchNear(network: ChainId, address: string, transfers: CryptoTransfer[]): Promise<void> {
  const quotes = await prisma.cryptoPaymentSession.findMany({
    where: { network, address, createdAt: { gte: new Date(Date.now() - 2 * WATCH_MS) } },
  });
  const claimed = new Set(
    (await prisma.cryptoTxClaim.findMany({ where: { network, txid: { in: transfers.map((t) => t.txid) } }, select: { txid: true } })).map((c) => c.txid),
  );
  const { skewMs } = WATCHED[network];
  for (const t of transfers) {
    if (claimed.has(t.txid)) continue;
    const meant = quotes.filter(
      (s) =>
        s.coin === t.coin &&
        s.createdAt <= t.createdAt &&
        t.blockTime.getTime() >= s.createdAt.getTime() - skewMs &&
        t.blockTime.getTime() <= s.expiresAt.getTime() + GRACE_MS &&
        nearAmount(big(s.units), big(t.units)),
    );
    if (meant.length !== 1 || meant[0].status !== 'OPEN') continue;
    const s = meant[0];
    const bps = parseChainVerify((await loadMerchantContext(s.accountId)).notifications.chainVerify).shortBps;
    const parts = await partsOf(s.orderId);
    const decision = settleAmount({ target: parts?.target ?? big(s.units), before: parts?.received ?? 0n, sent: big(t.units), bps });
    if (decision === 'pay') await assign(t, s);
    else await takePart(t, s, parts?.target ?? big(s.units));
    s.status = 'TAKEN';
  }
}

/** Part of the money arrived: keep it with the order and ask the buyer for the rest. */
async function takePart(t: CryptoTransfer, s: CryptoPaymentSession, target: bigint): Promise<void> {
  const took = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${s.orderId} FOR NO KEY UPDATE`;
    const order = await tx.order.findUniqueOrThrow({ where: { id: s.orderId } });
    const busy = await tx.cryptoPaymentSession.count({ where: { orderId: order.id, status: 'DETECTED' } });
    const claim = await tx.cryptoTxClaim.findUnique({ where: { network_txid: { network: t.network, txid: t.txid } } });
    if (!payable(order.status) || busy || (claim && claim.orderId !== order.id)) return false;
    const moved = await tx.cryptoPaymentSession.updateMany({ where: { id: s.id, status: 'OPEN' }, data: { status: 'PARTIAL', slot: null } });
    if (!moved.count) return false;
    await tx.cryptoTransfer.update({ where: { id: t.id }, data: { sessionId: s.id, accountId: s.accountId } });
    await tx.cryptoTxClaim.createMany({ data: [{ network: t.network, txid: t.txid, orderId: order.id }], skipDuplicates: true });
    // The rest is asked for in this coin only.
    await tx.cryptoPaymentSession.updateMany({ where: { orderId: order.id, status: 'OPEN', id: { not: s.id } }, data: { status: 'EXPIRED', slot: null } });
    const received = (await tx.cryptoTransfer.findMany({ where: { session: { orderId: order.id, status: 'PARTIAL' } }, select: { units: true } })).reduce((sum, x) => sum + big(x.units), 0n);
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'payment_partial',
        actor: 'blockchain',
        note: `Part of the payment arrived on ${netName(t.network)}: ${fromUnits(received, t.decimals)} of ${fromUnits(target, t.decimals)} ${t.coin}. The buyer is asked for the rest.`,
        meta: { txid: t.txid, from: t.from },
      },
    });
    return true;
  });
  // A second payment for an order already being paid, or a late one: a person decides.
  if (!took) return assign(t, s);
  await openTopUp(s.orderId);
  await emitCryptoEvent('crypto.payment_partial', s.orderId);
}

async function assign(t: CryptoTransfer, session: CryptoPaymentSession): Promise<void> {
  const problem = await prisma.$transaction(async (tx) => {
    // One decision at a time per order: two of its quotes can be paid together.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${session.orderId} FOR NO KEY UPDATE`;
    const took = await tx.cryptoPaymentSession.updateMany({ where: { id: session.id, status: 'OPEN' }, data: { status: 'DETECTED', slot: null } });
    if (!took.count) return SKIP;
    await tx.cryptoTransfer.update({ where: { id: t.id }, data: { sessionId: session.id, accountId: session.accountId } });

    const order = await tx.order.findUniqueOrThrow({ where: { id: session.orderId } });
    const claim = await tx.cryptoTxClaim.findUnique({ where: { network_txid: { network: t.network, txid: t.txid } } });
    // The buyer pasted the transaction ID first: settling finishes it.
    if (claim?.orderId === order.id) return null;
    const other = await tx.cryptoPaymentSession.count({ where: { orderId: order.id, id: { not: session.id }, status: 'DETECTED' } });
    if (other) return 'This order received a second payment.';
    if (!payable(order.status)) return `A payment arrived, but the order was already ${order.status.toLowerCase()}.`;

    await tx.order.update({ where: { id: order.id }, data: { paymentReference: shownTxid(t.network, t.txid), status: 'AWAITING_VERIFICATION' } });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'payment_detected',
        actor: 'blockchain',
        note: `Payment seen on ${netName(t.network)}: ${amountOf(t)} ${t.coin}. Waiting for confirmations.`,
        meta: { txid: t.txid, from: t.from, replacedReference: order.paymentReference },
      },
    });
    return null;
  });
  if (problem === SKIP) return;
  if (problem) return review(session.id, problem);
  await emitCryptoEvent('crypto.payment_detected', session.orderId);
}
const SKIP = 'skip';

/** Hand it to a person, and tell the merchant once. */
async function review(sessionId: string, note: string, from = ['DETECTED']): Promise<void> {
  const moved = await prisma.cryptoPaymentSession.updateMany({ where: { id: sessionId, status: { in: from } }, data: { status: 'REVIEW', note } });
  if (!moved.count) return;
  const s = await prisma.cryptoPaymentSession.findUniqueOrThrow({ where: { id: sessionId }, include: { order: true, transfer: true } });
  await emitCryptoEvent('crypto.payment_review', s.orderId);
  await notifyMerchantAlert(
    await loadMerchantContext(s.accountId),
    `Crypto payment to check: order ${s.order.ref}`,
    [note, ...(s.transfer ? [`${amountOf(s.transfer)} ${s.transfer.coin} on ${netName(s.network)}, transaction ${shownTxid(s.network, s.transfer.txid)}`] : []), 'MethodePay has not marked the order paid because of it. Please decide.'],
    { href: `${env.appUrl}/dashboard/crypto`, label: 'See the payment' },
  ).catch(() => false);
}

// ---------------------------------------------------------------- settle

async function settle(sessionId: string): Promise<void> {
  const s = await prisma.cryptoPaymentSession.findUnique({ where: { id: sessionId }, include: { transfer: true } });
  if (!s || s.status !== 'DETECTED' || !s.transfer) return;
  const result = await checkOrderOnChain(s.orderId);
  const order = await prisma.order.findUniqueOrThrow({ where: { id: s.orderId }, select: { status: true } });
  const claim = await prisma.cryptoTxClaim.findUnique({ where: { network_txid: { network: s.network, txid: s.transfer.txid } } });
  if (claim?.orderId === s.orderId && (order.status === 'PAID' || result?.status === 'verified')) return confirm(s, s.transfer);
  if (!payable(order.status)) return review(s.id, `A payment arrived, but the order was already ${order.status.toLowerCase()}.`);
  if (!result) return review(s.id, 'Automatic checking was switched off before this payment was confirmed.');
  if (result.status === 'pending' || result.status === 'error') return;
  if (result.status === 'not_found' && (await useReplacement(s, s.transfer))) return;
  // A node can be a little behind. After an hour, the payment was dropped.
  if (result.status === 'not_found' && Date.now() - s.updatedAt.getTime() < 3_600_000) return;
  await review(s.id, result.message);
}

/** The buyer raised the fee: the same payment, under a new transaction ID. */
async function useReplacement(s: CryptoPaymentSession, gone: CryptoTransfer): Promise<boolean> {
  if (!UTXO.includes(s.network)) return false;
  const next = await prisma.cryptoTransfer.findFirst({
    where: { network: s.network, to: gone.to, coin: gone.coin, units: gone.units, sessionId: null, id: { not: gone.id }, createdAt: { gte: gone.createdAt } },
    orderBy: { createdAt: 'desc' },
  });
  if (!next) return false;
  await prisma.$transaction([
    prisma.cryptoTransfer.update({ where: { id: gone.id }, data: { sessionId: null, dismissed: true } }),
    // The rate was kept for the moment the buyer first paid.
    prisma.cryptoTransfer.update({ where: { id: next.id }, data: { sessionId: s.id, accountId: s.accountId, blockTime: gone.blockTime } }),
    prisma.order.update({ where: { id: s.orderId }, data: { paymentReference: shownTxid(s.network, next.txid) } }),
  ]);
  return true;
}

async function confirm(s: CryptoPaymentSession, t: CryptoTransfer): Promise<void> {
  const parts = await partsOf(s.orderId);
  const pieces = [...(parts?.sessions ?? []).map((p) => ({ id: p.id, t: p.transfer })), { id: s.id, t }];
  const cents = splitCents(s.fiatCents, pieces.map((p) => big(p.t.units)));
  const [took] = await prisma.$transaction([
    prisma.cryptoPaymentSession.updateMany({ where: { id: { in: pieces.map((p) => p.id) }, status: { in: ['DETECTED', 'PARTIAL'] } }, data: { status: 'CONFIRMED' } }),
    prisma.cryptoLedgerEntry.createMany({
      data: pieces.map((p, i) => ({
        accountId: s.accountId, orderId: s.orderId, network: p.t.network, coin: p.t.coin, units: p.t.units, decimals: p.t.decimals,
        txid: p.t.txid, address: p.t.to, fiatCents: cents[i], currency: s.currency, rate: s.rate, transferId: p.t.id,
      })),
      skipDuplicates: true,
    }),
  ]);
  if (!took.count) return;
  await emitCryptoEvent('crypto.payment_confirmed', s.orderId);

  const target = parts?.target ?? big(s.units);
  const received = pieces.reduce((sum, p) => sum + big(p.t.units), 0n);
  const show = (units: bigint) => `${fromUnits(units, t.decimals)} ${t.coin}`;
  const extra = overpaidBy(target, received);
  if (extra > 0n) {
    const note = `The buyer sent ${show(received)}, ${show(extra)} more than asked. It is in your wallet: refund it from there if you wish.`;
    await prisma.orderEvent.create({ data: { orderId: s.orderId, type: 'overpaid', actor: 'blockchain', note } });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: s.orderId }, select: { ref: true } });
    await notifyMerchantAlert(await loadMerchantContext(s.accountId), `Order ${order.ref} was overpaid`, [note], {
      href: `${env.appUrl}/dashboard/orders/${s.orderId}`,
      label: 'See the order',
    }).catch(() => false);
  } else if (received < target) {
    const bps = parseChainVerify((await loadMerchantContext(s.accountId)).notifications.chainVerify).shortBps;
    await prisma.orderEvent.create({
      data: {
        orderId: s.orderId,
        type: 'short_accepted',
        actor: 'blockchain',
        note: `Received ${show(received)} of ${show(target)}: ${show(target - received)} short, accepted because the store accepts up to ${shortLabel(bps)} short.`,
      },
    });
  }
}

// ---------------------------------------------------------------- who calls it

/** One round of work for the background worker. Safe to run twice at once. */
export async function tick(budgetMs = 45_000): Promise<{ watched: number; scanned: number; settled: number; errors: number; nextMs: number }> {
  const started = Date.now();
  await prisma.cryptoPaymentSession.updateMany({
    where: { status: 'OPEN', watchUntil: { lte: new Date(started) } },
    data: { status: 'EXPIRED', slot: null },
  });

  await giveUpParts(started);

  const open = await prisma.cryptoPaymentSession.findMany({
    where: { OR: [{ status: 'OPEN' }, { status: 'DETECTED', network: { in: UTXO } }] },
    select: { network: true, address: true, status: true, expiresAt: true, updatedAt: true, order: { select: { status: true } } },
  });
  type Place = { network: ChainId; address: string; hot: boolean; last: number };
  const places = new Map<string, Place>();
  for (const s of open) {
    const id = scanId(s.network, s.address);
    const place = places.get(id) ?? { network: s.network as ChainId, address: s.address, hot: false, last: 0 };
    place.hot ||= s.status === 'DETECTED' ? started - s.updatedAt.getTime() < STUCK_MS : (s.expiresAt.getTime() + GRACE_MS > started && payable(s.order.status));
    places.set(id, place);
  }
  for (const s of await prisma.cryptoScanState.findMany({ where: { id: { in: [...places.keys()] } } })) places.get(s.id)!.last = s.lastRunAt?.getTime() ?? 0;
  // Longest unread first, so a busy day delays everyone a little and nobody for ever.
  const due = [...places.values()].filter((p) => started - p.last > (p.hot ? WATCHED[p.network].gapMs : SLOW_MS)).sort((a, b) => a.last - b.last);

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
  // Networks do not share a source, so a slow or busy one does not hold up the others.
  let more = false;
  const lane = async (network: ChainId) => {
    const width = widthOf(network);
    const toScan = due.filter((p) => p.network === network);
    const scanUntil = (ms: number) =>
      sideBySide(toScan, width, () => Date.now() - started <= ms, async (p) => {
        if (await attempt(`${p.network} scan`, () => scanAddress(p.network, p.address))) scanned += 1;
        if (p.network !== 'tron' || !process.env.TRONGRID_API_KEY) await new Promise((r) => setTimeout(r, PACE_MS));
      });
    // Reading new payments must leave time to finish those already seen.
    await scanUntil(budgetMs * 0.6);
    const toSettle = await detectedOn(network);
    await sideBySide(toSettle, width, () => Date.now() - started <= budgetMs + 10_000, async (id) => {
      if ((await attempt('settle', () => settle(id))) !== false) settled += 1;
    });
    await scanUntil(budgetMs);
    more ||= toScan.length > 0 || toSettle.length > 0;
  };
  const detectedNetworks = await prisma.cryptoPaymentSession.findMany({ where: { status: 'DETECTED' }, distinct: ['network'], select: { network: true } });
  await Promise.all([...new Set([...due.map((p) => p.network), ...detectedNetworks.map((s) => s.network as ChainId)])].map(lane));
  const waiting = [...places.values()].some((p) => p.hot) || (await prisma.cryptoPaymentSession.count({ where: { status: 'DETECTED', updatedAt: { gt: new Date(started - STUCK_MS) } } })) > 0;
  return { watched: places.size, scanned, settled, errors, nextMs: more ? MORE_WAIT_MS : waiting ? BUSY_WAIT_MS : IDLE_WAIT_MS };
}

/** Take work off the front of the list, `width` at a time, for as long as `go` says so. What is left stays in the list. */
async function sideBySide<T>(list: T[], width: number, go: () => boolean, work: (item: T) => Promise<void>): Promise<void> {
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (list.length && go()) await work(list.shift()!);
    }),
  );
}

/** Payments waiting for their confirmations, the one checked longest ago first, so none waits for ever behind newer ones. */
async function detectedOn(network: string): Promise<string[]> {
  const rows = await prisma.cryptoPaymentSession.findMany({
    where: { status: 'DETECTED', network },
    orderBy: { updatedAt: 'desc' },
    take: 2_000,
    select: { id: true, updatedAt: true, order: { select: { meta: true } } },
  });
  const now = Date.now();
  return rows
    .map((s) => ({ id: s.id, seen: s.updatedAt.getTime(), checked: Date.parse(storedCheck(s.order.meta)?.checkedAt ?? '') || 0 }))
    .filter((s) => now - s.seen < STUCK_MS || now - s.checked > STUCK_PACE_MS)
    .sort((a, b) => a.checked - b.checked || a.seen - b.seen)
    .map((s) => s.id);
}

/** The rest never came: after a day, the merchant decides about what did. */
async function giveUpParts(now: number): Promise<void> {
  const stale = await prisma.cryptoPaymentSession.findMany({ where: { status: 'PARTIAL', updatedAt: { lt: new Date(now - WATCH_MS) } }, distinct: ['orderId'], select: { orderId: true } });
  for (const { orderId } of stale) {
    const parts = await partsOf(orderId);
    if (!parts) continue;
    const last = parts.sessions[parts.sessions.length - 1];
    const detected = await prisma.cryptoPaymentSession.count({ where: { orderId, status: 'DETECTED' } });
    if (detected || now - last.updatedAt.getTime() < WATCH_MS) continue;
    await prisma.cryptoPaymentSession.updateMany({ where: { orderId, status: 'OPEN' }, data: { status: 'EXPIRED', slot: null } });
    const coin = last.transfer.coin;
    const note = `Only part was paid: ${fromUnits(parts.received, last.decimals)} of ${fromUnits(parts.target, last.decimals)} ${coin}. The rest did not arrive within a day.`;
    const earlier = parts.sessions.slice(0, -1).map((p) => p.id);
    if (earlier.length) await prisma.cryptoPaymentSession.updateMany({ where: { id: { in: earlier }, status: 'PARTIAL' }, data: { status: 'REVIEW', note } });
    await review(last.id, note, ['PARTIAL']);
  }
}

export async function heartbeat(): Promise<void> {
  const lastOkAt = new Date();
  await prisma.cryptoScanState.upsert({ where: { id: 'worker' }, create: { id: 'worker', lastOkAt }, update: { lastOkAt } });
}

export type BuyerView =
  | { state: 'none' | 'waiting' | 'detected' | 'review'; confirmations?: number; required?: number }
  /** Part arrived: what came, and the quote for the rest. */
  | { state: 'partial'; received: string; amount: string; coin: string; network: string; address: string; expiresAt: number };

/**
 * The buyer's open page asks where the payment stands, and asking also looks
 * at the chain. So detection works even while the worker is stopped.
 */
export async function pokeOrder(orderId: string): Promise<BuyerView> {
  // Buyers' pages are often the first to notice that the worker stopped.
  void import('./health').then((h) => h.checkOrbit()).catch(() => null);
  const mine = () => prisma.cryptoPaymentSession.findMany({ where: { orderId } });
  const sessions = await mine();
  if (!sessions.length) return { state: 'none' };
  const fresh = sessions.filter((s) => s.status === 'OPEN' && s.expiresAt.getTime() + GRACE_MS > Date.now());
  await Promise.all(fresh.map((s) => scanAddress(s.network as ChainId, s.address, WATCHED[s.network as ChainId].gapMs).catch(() => false)));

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
  if (has('PARTIAL')) {
    const [rest, parts] = [await openTopUp(orderId), await partsOf(orderId)];
    if (rest && parts) {
      return { state: 'partial', received: fromUnits(parts.received, rest.decimals), amount: amountOf(rest), coin: rest.coin, network: netName(rest.network), address: rest.address, expiresAt: rest.expiresAt.getTime() };
    }
  }
  return { state: has('REVIEW') ? 'review' : 'waiting' };
}

// ---------------------------------------------------------------- for the merchant

/** Most of each kind listed at once. */
const SHOWN = 20;

/** Payments a person has to look at, and when the worker was last seen. */
export async function paymentsToCheck(accountId: string) {
  const [reviews, loose, worker] = await Promise.all([
    prisma.cryptoPaymentSession.findMany({
      where: { accountId, status: 'REVIEW' },
      include: { order: { select: { id: true, ref: true } }, transfer: true },
      orderBy: { updatedAt: 'desc' },
      take: SHOWN + 1,
    }),
    prisma.cryptoTransfer.findMany({ where: { accountId, sessionId: null, dismissed: false }, orderBy: { blockTime: 'desc' }, take: SHOWN + 1 }),
    prisma.cryptoScanState.findUnique({ where: { id: 'worker' } }),
  ]);
  const claims = await prisma.cryptoTxClaim.findMany({ where: { txid: { in: loose.map((t) => t.txid) } }, select: { txid: true } });
  const claimed = new Set(claims.map((c) => c.txid));
  const row = (t: CryptoTransfer) => ({ amount: `${amountOf(t)} ${t.coin}`, network: netName(t.network), at: t.blockTime, url: orbitNetwork(t.network as ChainId).explorerTx + shownTxid(t.network, t.txid) });
  return {
    items: [
      ...reviews.slice(0, SHOWN).flatMap((s) => (s.transfer ? [{ kind: 'review', id: s.id, note: s.note, order: s.order as { id: string; ref: string } | null, ...row(s.transfer) }] : [])),
      ...loose
        .slice(0, SHOWN)
        .filter((t) => !claimed.has(t.txid))
        .map((t) => ({ kind: 'unmatched', id: t.id, note: 'This amount matches no open order.', order: null, ...row(t) })),
    ],
    more: reviews.length > SHOWN || loose.length > SHOWN,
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
