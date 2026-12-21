import 'server-only';
import type { CryptoLedgerEntry, CryptoPaymentSession, CryptoTransfer, Order, Prisma } from '@prisma/client';
import type { ChainId } from '../chain/verify';
import { storedCheck } from '../chain/reconcile';
import { prisma } from '../db';
import { decimalString } from '../money';
import { dispatchWebhook, type WebhookEvent } from '../webhooks';
import { orbitNetwork } from './registry';
import { shownTxid } from './slots';
import { fromUnits } from './units';

/**
 * One order's crypto payment, as webhooks and the API describe it. Amounts are
 * strings of the coin itself (never floats), and a coin is always named with
 * its network.
 */

export type CryptoPaymentState = 'waiting' | 'part_paid' | 'detected' | 'confirmed' | 'to_check' | 'none';

type Session = CryptoPaymentSession & { transfer: CryptoTransfer | null };
type OrderLike = Pick<Order, 'id' | 'ref' | 'status' | 'amountCents' | 'currency' | 'meta'>;

const big = (d: Prisma.Decimal) => BigInt(d.toFixed(0));
const STATE: Record<string, CryptoPaymentState> = { CONFIRMED: 'confirmed', DETECTED: 'detected', PARTIAL: 'part_paid', REVIEW: 'to_check' };

/** Pure: the payment of one order from its sessions and ledger lines. */
export function describeCryptoPayment(order: OrderLike, sessions: Session[], lines: CryptoLedgerEntry[]) {
  // Refunds are the ledger's negative lines.
  const ledger = lines.filter((l) => !l.units.isNegative());
  const refundLines = lines.filter((l) => l.units.isNegative());
  const ordered = [...sessions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const seen = ordered.filter((s) => s.transfer && STATE[s.status]);
  // Not found by MethodePay but checked from the transaction ID the buyer pasted.
  const check = storedCheck(order.meta);
  const pasted = !seen.length && !ledger.length && check?.chain && check.coin && check.txid && (check.status === 'verified' || check.status === 'pending') ? check : null;
  const rank: CryptoPaymentState[] = ['confirmed', 'detected', 'part_paid', 'to_check'];
  const state: CryptoPaymentState = seen.length
    ? rank.find((r) => seen.some((s) => STATE[s.status] === r))!
    : ledger.length
      ? 'confirmed'
      : pasted
        ? pasted.status === 'verified' ? 'confirmed' : 'detected'
      : ordered.some((s) => s.status === 'OPEN' && s.watchUntil > new Date())
        ? 'waiting'
        : 'none';

  // Which coin and address: the first payment, or the latest quote.
  const main = ledger[0] ?? seen[0]?.transfer ?? (pasted ? { network: pasted.chain!, coin: pasted.coin!, decimals: decimalsOf(pasted.chain!, pasted.coin!) } : null);
  // Matched by hand: no quote was paid, so none is shown.
  const quote = seen[0] ?? (ledger.length || pasted ? null : ([...ordered].reverse().find((s) => s.status === 'OPEN') ?? null));
  const network = (main?.network ?? quote?.network ?? null) as ChainId | null;
  const coin = main?.coin ?? quote?.coin ?? null;
  const decimals = main?.decimals ?? quote?.decimals ?? 0;
  const net = network ? orbitNetwork(network) : null;
  const link = (txid: string) => (net && network ? net.explorerTx + shownTxid(network, txid) : null);

  // Confirmed money is in the ledger; the rest is what was seen so far.
  const payments = pasted
    ? [{ txid: shownTxid(pasted.chain!, pasted.txid!), amount: pastedAmount(pasted), status: pasted.status === 'verified' ? 'confirmed' : 'detected', explorer_url: pasted.explorerUrl ?? link(pasted.txid!), at: pasted.checkedAt }]
    : ledger.length
    ? ledger.map((l) => ({ txid: shownTxid(l.network, l.txid), amount: fromUnits(big(l.units), l.decimals), status: 'confirmed', explorer_url: link(l.txid), at: l.createdAt.toISOString() }))
    : seen.map((s) => ({
        txid: shownTxid(s.transfer!.network, s.transfer!.txid),
        amount: fromUnits(big(s.transfer!.units), s.transfer!.decimals),
        status: STATE[s.status],
        explorer_url: link(s.transfer!.txid),
        at: s.transfer!.blockTime.toISOString(),
      }));
  const received = pasted ? BigInt(pasted.units ?? '0') : (ledger.length ? ledger.map((l) => big(l.units)) : seen.map((s) => big(s.transfer!.units))).reduce((a, b) => a + b, 0n);
  // The first part's quote is the amount asked; a quote alone, if nothing came yet.
  const asked = seen[0] ? big(seen[0].units) : quote ? big(quote.units) : null;
  const review = ordered.find((s) => s.status === 'REVIEW');

  return {
    order_ref: order.ref,
    order_status: order.status,
    order_amount: decimalString(order.amountCents, order.currency),
    currency: order.currency,
    state,
    coin,
    network,
    network_name: net?.name ?? null,
    address: quote?.address ?? (ledger[0]?.address || null),
    amount_asked: asked !== null ? fromUnits(asked, decimals) : null,
    amount_received: payments.length ? fromUnits(received, decimals) : null,
    over_by: asked !== null && received > asked && payments.length ? fromUnits(received - asked, decimals) : null,
    short_by: asked !== null && received < asked && payments.length ? fromUnits(asked - received, decimals) : null,
    rate: quote?.rate || ledger[0]?.rate || null,
    quote_expires_at: state === 'waiting' && quote ? quote.expiresAt.toISOString() : null,
    note: review?.note || null,
    payments,
    amount_refunded: refundLines.length ? fromUnits(refundLines.reduce((s, l) => s - big(l.units), 0n), decimals) : null,
    refunds: refundLines.map((l) => ({
      txid: shownTxid(l.network, l.txid),
      amount: fromUnits(-big(l.units), l.decimals),
      to: l.address,
      value: decimalString(-l.fiatCents, l.currency),
      explorer_url: link(l.txid),
      at: l.createdAt.toISOString(),
    })),
  };
}

export type CryptoPayment = ReturnType<typeof describeCryptoPayment>;

function decimalsOf(network: ChainId, coin: string): number {
  const net = orbitNetwork(network);
  return net.tokens.find((t) => t.coin === coin)?.decimals ?? net.native.decimals;
}
const pastedAmount = (c: NonNullable<ReturnType<typeof storedCheck>>) =>
  c.units ? fromUnits(BigInt(c.units), decimalsOf(c.chain!, c.coin!)) : String(c.amount ?? '');

export async function cryptoPaymentOf(orderId: string): Promise<CryptoPayment | null> {
  const [order, ledger] = await Promise.all([
    prisma.order.findUnique({ where: { id: orderId }, include: { cryptoSessions: { include: { transfer: true } } } }),
    prisma.cryptoLedgerEntry.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } }),
  ]);
  return order ? describeCryptoPayment(order, order.cryptoSessions, ledger) : null;
}

/** Tell the merchant's systems. Never stops the payment work it reports on. */
export async function emitCryptoEvent(event: WebhookEvent, orderId: string): Promise<void> {
  try {
    const payment = await cryptoPaymentOf(orderId);
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { accountId: true } });
    if (payment && order) await dispatchWebhook(order.accountId, event, payment);
  } catch (e) {
    console.error(`[orbit] ${event} webhook failed`, e instanceof Error ? e.message : e);
  }
}
