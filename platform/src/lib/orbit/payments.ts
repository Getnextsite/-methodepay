import 'server-only';
import type { CryptoPaymentSession, CryptoTransfer, Order, Prisma } from '@prisma/client';
import { CRYPTO_RAILS, storedCheck, type StoredCheck } from '../chain/reconcile';
import { verifyPayment, type ChainId } from '../chain/verify';
import { parseChainVerify } from '../chain/settings';
import { prisma } from '../db';
import { markPaid } from '../orders';
import { orbitNetwork } from './registry';
import { WATCHED } from './scan';
import { shownTxid } from './slots';
import { fromUnits, toUnits } from './units';
import { emitCryptoEvent } from './api';

/** What the Crypto payments screen shows, and its one action. */

const DAY = 86_400_000;
const rails = { in: [...CRYPTO_RAILS] };

export const CRYPTO_FILTERS = [
  { id: '', label: 'All' },
  { id: 'paid', label: 'Paid' },
  { id: 'confirming', label: 'Being checked' },
  { id: 'waiting', label: 'Waiting for the buyer' },
  { id: 'review', label: 'To check' },
] as const;
export type CryptoFilter = (typeof CRYPTO_FILTERS)[number]['id'];

type Tone = 'good' | 'warn' | 'idle';
type SessionRow = CryptoPaymentSession & { transfer: CryptoTransfer | null };
type OrderRow = Pick<Order, 'id' | 'ref' | 'status' | 'amountCents' | 'currency' | 'buyerName' | 'buyerEmail' | 'createdAt' | 'txid' | 'paymentReference' | 'meta'> & {
  cryptoSessions: SessionRow[];
};

export type CryptoRow = {
  id: string; ref: string; buyerName: string; buyerEmail: string; createdAt: Date; amountCents: number; currency: string;
  state: { label: string; tone: Tone; note?: string };
  /** Null until something was quoted or seen. `expected` means: asked for, not received. */
  crypto: { amount: string; coin: string; network: string; networkName: string; expected: boolean } | null;
  txid: string | null;
  url: string | null;
};

const select = {
  id: true, ref: true, status: true, amountCents: true, currency: true, buyerName: true, buyerEmail: true, createdAt: true,
  txid: true, paymentReference: true, meta: true,
  cryptoSessions: { include: { transfer: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.OrderSelect;

function stateOf(o: OrderRow, check: StoredCheck | null): CryptoRow['state'] {
  if (o.status === 'PAID') return { label: 'Paid', tone: 'good' };
  if (o.status === 'REFUNDED') return { label: 'Refunded', tone: 'idle' };
  if (o.status === 'CANCELLED' || o.status === 'EXPIRED') return { label: o.status === 'CANCELLED' ? 'Cancelled' : 'Expired', tone: 'idle' };
  const review = o.cryptoSessions.find((s) => s.status === 'REVIEW');
  if (review) return { label: 'To check', tone: 'warn', note: review.note };
  if (o.cryptoSessions.some((s) => s.status === 'PARTIAL')) return { label: 'Part paid', tone: 'warn', note: 'The buyer was asked for the rest. If it does not arrive within a day, it is listed for you to check.' };
  if (o.status === 'PENDING') return { label: 'Waiting for the buyer', tone: 'idle' };
  if (check?.status === 'verified') return { label: 'Verified: confirm it', tone: 'warn', note: 'The payment is on the blockchain. Mark the order paid when you are ready.' };
  if (check?.status === 'pending') return { label: `Confirming ${check.confirmations ?? 0}/${check.required ?? '?'}`, tone: 'idle' };
  if (!check || check.status === 'not_found' || check.status === 'error') return { label: 'Being checked', tone: 'idle', note: check?.message };
  return { label: 'Not accepted', tone: 'warn', note: check.message };
}

/** Pure: one order as the screen and the export show it. */
export function cryptoRow(o: OrderRow): CryptoRow {
  const check = storedCheck(o.meta);
  const rank = ['CONFIRMED', 'DETECTED', 'PARTIAL', 'REVIEW'];
  const paid = o.cryptoSessions.filter((s) => s.transfer && rank.includes(s.status)).sort((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status))[0];
  // Paid in parts: all of them together, the latest transaction shown.
  const together = paid ? o.cryptoSessions.filter((s) => s.transfer && s.coin === paid.coin && s.network === paid.network && (paid.status === 'CONFIRMED' ? s.status === 'CONFIRMED' : s.status === 'PARTIAL' || s.id === paid.id)) : [];
  let crypto: CryptoRow['crypto'] = null;
  let txid: string | null = null;
  let url: string | null = null;
  const name = (network: string) => orbitNetwork(network as ChainId).name;

  // A payment under review did not pay the order when another one was verified for it.
  if (paid?.transfer && !(paid.status === 'REVIEW' && check?.status === 'verified')) {
    const t = paid.transfer;
    const units = together.reduce((sum, s) => sum + BigInt(s.transfer!.units.toFixed(0)), 0n);
    crypto = { amount: fromUnits(units, t.decimals), coin: t.coin, network: t.network, networkName: name(t.network), expected: false };
    txid = shownTxid(t.network, t.txid);
    url = orbitNetwork(t.network as ChainId).explorerTx + txid;
  } else if (check?.chain && check.coin && check.txid) {
    const decimals = decimalsOf(check.chain, check.coin);
    const amount = check.units ? fromUnits(BigInt(check.units), decimals) : plain(check.amount ?? 0, decimals);
    crypto = { amount, coin: check.coin, network: check.chain, networkName: name(check.chain), expected: false };
    txid = shownTxid(check.chain, check.txid);
    url = check.explorerUrl ?? null;
  } else {
    txid = o.txid || o.paymentReference || null;
    const open = o.cryptoSessions.find((s) => s.status === 'OPEN');
    if (open && o.status === 'PENDING') {
      crypto = { amount: fromUnits(BigInt(open.units.toFixed(0)), open.decimals), coin: open.coin, network: open.network, networkName: name(open.network), expected: true };
    }
  }
  return {
    id: o.id, ref: o.ref, buyerName: o.buyerName, buyerEmail: o.buyerEmail, createdAt: o.createdAt, amountCents: o.amountCents, currency: o.currency,
    state: stateOf(o, check), crypto, txid, url,
  };
}

function decimalsOf(network: ChainId, coin: string): number {
  const net = orbitNetwork(network);
  return net.tokens.find((t) => t.coin === coin)?.decimals ?? net.native.decimals;
}
/** A stored number as plain text: never "1e-7". */
const plain = (n: number, decimals: number) => fromUnits(toUnits(n.toFixed(Math.min(decimals, 12)), decimals), decimals);

export function whereOf(accountId: string, filter: CryptoFilter, query: string): Prisma.OrderWhereInput {
  const open = { some: { status: 'OPEN', watchUntil: { gt: new Date() } } };
  const review = { some: { status: 'REVIEW' } };
  const byFilter: Record<CryptoFilter, Prisma.OrderWhereInput> = {
    // Every crypto order where a buyer got as far as an amount, or said they paid.
    '': { OR: [{ status: { in: ['PAID', 'REFUNDED', 'AWAITING_VERIFICATION'] } }, { cryptoSessions: review }, { cryptoSessions: { some: { status: 'PARTIAL' } } }, { status: 'PENDING', cryptoSessions: open }] },
    paid: { status: 'PAID' },
    confirming: { status: 'AWAITING_VERIFICATION', cryptoSessions: { none: { status: 'REVIEW' } } },
    waiting: { status: 'PENDING', OR: [{ cryptoSessions: open }, { cryptoSessions: { some: { status: 'PARTIAL' } } }] },
    review: { cryptoSessions: review },
  };
  const has = (field: 'ref' | 'buyerEmail' | 'buyerName' | 'txid' | 'paymentReference') => ({ [field]: { contains: query, mode: 'insensitive' as const } });
  return {
    accountId,
    paymentMethod: rails,
    AND: [byFilter[filter], query ? { OR: [has('ref'), has('buyerEmail'), has('buyerName'), has('txid'), has('paymentReference')] } : {}],
  };
}

export async function listCryptoPayments(accountId: string, opts: { filter: CryptoFilter; query: string; page: number; perPage: number }) {
  const where = whereOf(accountId, opts.filter, opts.query);
  const [orders, total] = await Promise.all([
    prisma.order.findMany({ where, select, orderBy: { createdAt: 'desc' }, take: opts.perPage, skip: (opts.page - 1) * opts.perPage }),
    prisma.order.count({ where }),
  ]);
  return { rows: orders.map(cryptoRow), total };
}

const MAX_ROWS = 5_000;

/** Paid crypto orders since a date, by the day they were paid. Refunded ones are left out. */
export async function paidCryptoRows(accountId: string, since: Date): Promise<(CryptoRow & { paidAt: Date })[]> {
  const orders = await prisma.order.findMany({
    where: { accountId, paymentMethod: rails, status: 'PAID', events: { some: { type: 'paid', createdAt: { gte: since } } } },
    select: { ...select, events: { where: { type: 'paid' }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
    orderBy: { createdAt: 'desc' },
    take: MAX_ROWS,
  });
  return orders.map((o) => ({ ...cryptoRow(o), paidAt: o.events[0].createdAt }));
}

export type CoinTotal = { coin: string; network: string; networkName: string; payments: number; amount: string };

/** Pure: what arrived, per coin and network. Never added up across coins. */
export function coinTotals(rows: CryptoRow[]): CoinTotal[] {
  const totals = new Map<string, { coin: string; network: string; networkName: string; payments: number; units: bigint }>();
  for (const { crypto } of rows) {
    if (!crypto || crypto.expected) continue;
    const id = `${crypto.network}:${crypto.coin}`;
    const t = totals.get(id) ?? { coin: crypto.coin, network: crypto.network, networkName: crypto.networkName, payments: 0, units: 0n };
    t.payments += 1;
    t.units += toUnits(crypto.amount, decimalsOf(crypto.network as ChainId, crypto.coin));
    totals.set(id, t);
  }
  return [...totals.values()]
    .sort((a, b) => b.payments - a.payments || a.coin.localeCompare(b.coin))
    .map(({ units, ...t }) => ({ ...t, amount: fromUnits(units, decimalsOf(t.network as ChainId, t.coin)) }));
}

export async function cryptoSummary(accountId: string, days = 30) {
  const [rows, confirming] = await Promise.all([
    paidCryptoRows(accountId, new Date(Date.now() - days * DAY)),
    prisma.order.count({ where: whereOf(accountId, 'confirming', '') }),
  ]);
  const fiat = new Map<string, number>();
  for (const r of rows) fiat.set(r.currency, (fiat.get(r.currency) ?? 0) + r.amountCents);
  const byCoin = coinTotals(rows);
  return {
    confirming,
    paid: rows.length,
    /** Largest first; a store can sell in several currencies. */
    fiat: [...fiat].map(([currency, cents]) => ({ currency, cents })).sort((a, b) => b.cents - a.cents),
    byCoin,
    withoutAmount: rows.length - byCoin.reduce((sum, c) => sum + c.payments, 0),
  };
}

// ---------------------------------------------------------------- tie a payment to an order

const payable = { in: ['PENDING' as const, 'AWAITING_VERIFICATION' as const] };

/** Unpaid crypto orders a loose payment could belong to, newest first. */
export async function ordersToMatch(accountId: string) {
  return prisma.order.findMany({
    where: { accountId, status: payable, createdAt: { gte: new Date(Date.now() - 30 * DAY) }, OR: [{ paymentMethod: rails }, { paymentMethod: null }] },
    select: { id: true, ref: true, amountCents: true, currency: true, buyerName: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

/**
 * The merchant says which order a loose payment is for. They decide about the
 * amount; that the money really arrived is checked on the blockchain again.
 */
export async function assignPayment(accountId: string, transferId: string, orderId: string, actor: string): Promise<{ error?: string; ref?: string }> {
  const [t, order, settings] = await Promise.all([
    prisma.cryptoTransfer.findFirst({ where: { id: transferId, accountId, sessionId: null, dismissed: false } }),
    prisma.order.findFirst({ where: { id: orderId, accountId } }),
    prisma.notificationSettings.findUnique({ where: { accountId }, select: { chainVerify: true } }),
  ]);
  if (!t) return { error: 'That payment is no longer in the list.' };
  if (!order) return { error: 'Pick an order.' };
  if (order.status !== 'PENDING' && order.status !== 'AWAITING_VERIFICATION') return { error: `Order ${order.ref} is already ${order.status.toLowerCase()}.` };
  const busy = await prisma.cryptoPaymentSession.count({ where: { orderId, status: 'DETECTED' } });
  if (busy) return { error: `Order ${order.ref} already has a payment that is being confirmed.` };

  const network = t.network as ChainId;
  const units = BigInt(t.units.toFixed(0));
  const { valueCents: _, ...result } = await verifyPayment({
    txid: t.txid,
    wallets: [{ coin: t.coin, network: WATCHED[network].label, address: t.to }],
    order,
    locked: { coin: t.coin, units },
    matched: true,
    finality: parseChainVerify(settings?.chainVerify).finality,
  });
  if (result.status === 'pending') return { error: `The network has not confirmed this payment enough yet (${result.confirmations ?? 0} of ${result.required ?? '?'}). Try again in a few minutes.` };
  if (result.status === 'error') return { error: 'The blockchain service did not answer. Try again in a moment.' };
  if (result.status === 'not_found') return { error: 'The blockchain does not know this transaction any more, so it cannot pay an order.' };
  if (result.status !== 'verified') return { error: `This payment cannot be used: ${result.message}` };

  const amount = `${fromUnits(units, t.decimals)} ${t.coin}`;
  const won = await prisma.$transaction(async (tx) => {
    // One decision at a time per order, as in the engine.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR NO KEY UPDATE`;
    const now = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
    if (now.status !== 'PENDING' && now.status !== 'AWAITING_VERIFICATION') return false;
    if (await tx.cryptoPaymentSession.count({ where: { orderId: order.id, status: 'DETECTED' } })) return false;
    await tx.cryptoTxClaim.createMany({ data: [{ network, txid: t.txid, orderId: order.id }], skipDuplicates: true });
    const claim = await tx.cryptoTxClaim.findUnique({ where: { network_txid: { network, txid: t.txid } } });
    if (claim?.orderId !== order.id) return false;
    const taken = await tx.cryptoTransfer.updateMany({ where: { id: t.id, sessionId: null, dismissed: false }, data: { dismissed: true } });
    if (!taken.count) return false;
    const meta = now.meta && typeof now.meta === 'object' && !Array.isArray(now.meta) ? now.meta : {};
    await tx.order.update({
      where: { id: order.id },
      data: { paymentReference: shownTxid(network, t.txid), status: 'AWAITING_VERIFICATION', meta: { ...meta, chain: { ...result, checkedAt: new Date().toISOString() } } as object },
    });
    await tx.cryptoLedgerEntry.createMany({
      data: [
        {
          accountId, orderId: order.id, network, coin: t.coin, units: t.units, decimals: t.decimals, txid: t.txid, address: t.to,
          // No rate was agreed: the merchant accepted the amount as it is.
          fiatCents: order.amountCents, currency: order.currency, rate: '', transferId: t.id,
        },
      ],
      skipDuplicates: true,
    });
    return true;
  });
  if (!won) return { error: 'This payment or this order was settled in the meantime. Refresh the page.' };
  await markPaid(order.id, {
    txid: shownTxid(network, t.txid),
    actor,
    note: `Matched by hand to a payment of ${amount} on ${orbitNetwork(network).name}.`,
  });
  await emitCryptoEvent('crypto.payment_confirmed', order.id);
  return { ref: order.ref };
}
