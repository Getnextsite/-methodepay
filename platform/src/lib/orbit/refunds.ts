import 'server-only';
import { cleanTxid, verifyPayment, type ChainId } from '../chain/verify';
import { prisma } from '../db';
import { markRefunded } from '../orders';
import { canonicalAddress } from './address';
import { cryptoPaymentOf, emitCryptoEvent } from './api';
import { orbitNetwork } from './registry';
import { WATCHED } from './scan';
import { shownTxid } from './slots';
import { fromUnits, toUnits } from './units';

/**
 * Crypto refunds. The merchant sends the money back from their own wallet,
 * then tells MethodePay the transaction. MethodePay checks on the blockchain
 * that it really sent the order's coin, on its network, to the address given,
 * and records it: a negative line in the ledger, the order's history, a
 * webhook. MethodePay never sends money itself.
 */

export const refundTransferId = (network: string, txid: string) => `refund:${network}:${txid}`;

/** Pure: the share of the order value a refund stands for, never more than what is left. */
export function refundCents(input: { orderCents: number; refundedCents: number; received: bigint; refund: bigint; wholeOrder: boolean }): number {
  const left = Math.max(0, input.orderCents - input.refundedCents);
  if (input.wholeOrder || input.received <= 0n) return left;
  return Math.min(left, Number((BigInt(input.orderCents) * input.refund) / input.received));
}

export type RefundResult = { error: string } | { amount: string; coin: string; network: string; refunded: boolean; already?: boolean };

export async function recordCryptoRefund(
  accountId: string,
  orderId: string,
  input: { txid: string; to: string; wholeOrder: boolean; actor: string; reason?: string; notify?: boolean },
): Promise<RefundResult> {
  const order = await prisma.order.findFirst({ where: { id: orderId, accountId } });
  if (!order) return { error: 'That order no longer exists.' };
  if (order.status !== 'PAID' && order.status !== 'REFUNDED') return { error: `Only a paid order can be refunded; this one is ${order.status.toLowerCase()}.` };
  const payment = await cryptoPaymentOf(order.id);
  if (!payment?.network || !payment.coin || !payment.amount_received) {
    return { error: 'MethodePay has no checked crypto payment for this order, so it cannot check a refund either. Record the refund without a transaction.' };
  }
  const network = payment.network as ChainId;
  const coin = payment.coin;
  const net = orbitNetwork(network);
  const decimals = net.tokens.find((t) => t.coin === coin)?.decimals ?? net.native.decimals;
  const txid = cleanTxid(input.txid);
  const to = canonicalAddress(input.to);
  if (!txid) return { error: 'Paste the transaction ID of the refund.' };
  if (!to) return { error: 'Give the address the refund was sent to.' };

  // Sent to the store's own address it would "verify", and be no refund at all.
  const own = await prisma.wallet.findMany({ where: { accountId }, select: { address: true } });
  if (own.some((w) => canonicalAddress(w.address).toLowerCase() === to.toLowerCase())) {
    return { error: 'That is one of your own payout addresses. Give the address the money was sent back to.' };
  }

  const result = await verifyPayment({
    txid,
    wallets: [{ coin, network: WATCHED[network]?.label ?? net.name, address: to }],
    order,
    locked: { coin, units: 1n },
    matched: true,
  });
  if (result.status === 'pending') return { error: 'The network has not confirmed this refund yet. Try again in a few minutes.' };
  if (result.status === 'error') return { error: 'The blockchain service did not answer. Try again in a moment.' };
  if (result.status !== 'verified' || !result.units) {
    return { error: `MethodePay could not find ${coin} on ${net.name} sent to that address in this transaction. ${result.message}`.trim() };
  }
  const units = BigInt(result.units);
  const chainTxid = result.txid ?? txid;
  const shown = shownTxid(network, chainTxid);

  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR NO KEY UPDATE`;
    // A transaction counts once: as a payment or a refund, for one order.
    await tx.cryptoTxClaim.createMany({ data: [{ network, txid: chainTxid, orderId: order.id }], skipDuplicates: true });
    const claim = await tx.cryptoTxClaim.findUnique({ where: { network_txid: { network, txid: chainTxid } } });
    if (claim?.orderId !== order.id) return 'taken' as const;
    const lines = await tx.cryptoLedgerEntry.findMany({ where: { orderId: order.id } });
    if (lines.some((l) => l.transferId === refundTransferId(network, chainTxid))) return 'again' as const;
    if (lines.some((l) => l.txid === chainTxid)) return 'payment' as const;
    const received = lines.filter((l) => !l.units.isNegative()).reduce((s, l) => s + BigInt(l.units.toFixed(0)), 0n) || toUnits(payment.amount_received!, decimals);
    const refundedCents = lines.filter((l) => l.units.isNegative()).reduce((s, l) => s - l.fiatCents, 0);
    const cents = refundCents({ orderCents: order.amountCents, refundedCents, received, refund: units, wholeOrder: input.wholeOrder });
    await tx.cryptoLedgerEntry.create({
      data: {
        accountId, orderId: order.id, network, coin, units: (-units).toString(), decimals, txid: chainTxid, address: to,
        fiatCents: -cents, currency: order.currency, rate: '', transferId: refundTransferId(network, chainTxid),
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'crypto_refund',
        actor: input.actor,
        note: `Refund checked on ${net.name}: ${fromUnits(units, decimals)} ${coin} sent to ${to}, transaction ${shown}.${input.wholeOrder ? '' : ' Part of the order; it stays paid.'}`,
        meta: { txid: chainTxid, to, units: units.toString(), wholeOrder: input.wholeOrder },
      },
    });
    return 'ok' as const;
  });
  if (outcome === 'taken') return { error: 'This transaction is already recorded for another order.' };
  if (outcome === 'payment') return { error: 'That is a payment for this order, not a refund.' };
  if (outcome === 'again') return { amount: fromUnits(units, decimals), coin, network: net.name, refunded: order.status === 'REFUNDED', already: true };

  if (input.wholeOrder) await markRefunded(order.id, { reason: input.reason ?? '', actor: input.actor, notify: input.notify });
  await emitCryptoEvent('crypto.refund_recorded', order.id);
  return { amount: fromUnits(units, decimals), coin, network: net.name, refunded: input.wholeOrder || order.status === 'REFUNDED' };
}
