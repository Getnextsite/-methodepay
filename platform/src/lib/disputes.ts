import 'server-only';
import type { Order } from '@prisma/client';
import { prisma } from './db';
import { env } from './env';
import { formatMoney } from './money';
import { loadMerchantContext } from './gateway/context';
import { notifyMerchantAlert } from './notifier';

/**
 * Disputes live on the order's audit trail (dispute_opened / dispute_closed)
 * rather than changing its status: a disputed order is still a paid order
 * until the bank decides.
 */

export type DisputeState = { openedAt: Date; note: string; closedAt: Date | null; outcome: string | null } | null;

export function disputeState(events: { type: string; note: string | null; createdAt: Date }[]): DisputeState {
  const latest = (type: string) =>
    events.filter((e) => e.type === type).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  const opened = latest('dispute_opened');
  if (!opened) return null;
  const closed = latest('dispute_closed');
  const over = closed && closed.createdAt >= opened.createdAt ? closed : null;
  return { openedAt: opened.createdAt, note: opened.note ?? '', closedAt: over?.createdAt ?? null, outcome: over?.note ?? null };
}

type OrderRef = Pick<Order, 'id' | 'ref' | 'accountId'>;

export async function openDispute(
  order: OrderRef,
  d: {
    actor: string;
    reason: string;
    amount?: { cents: number; currency: string };
    respondBy?: Date | null;
    externalId?: string;
    /** False when the merchant is the one telling us. */
    alert?: boolean;
  },
): Promise<void> {
  const note = [
    d.reason,
    d.amount ? `Amount: ${formatMoney(d.amount.cents, d.amount.currency)}.` : '',
    d.respondBy ? `Respond by ${d.respondBy.toISOString().slice(0, 16).replace('T', ' ')} UTC.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  await prisma.orderEvent.create({
    data: {
      orderId: order.id,
      type: 'dispute_opened',
      actor: d.actor,
      note,
      meta: { externalId: d.externalId ?? null, respondBy: d.respondBy?.toISOString() ?? null },
    },
  });
  if (d.alert === false) return;
  await tell(order, `Dispute opened on order ${order.ref}`, [
    note,
    'Open the order to get its evidence file, then answer the dispute where it was raised.',
  ]);
}

export async function closeDispute(order: OrderRef, d: { actor: string; note: string; alert?: boolean }): Promise<void> {
  await prisma.orderEvent.create({ data: { orderId: order.id, type: 'dispute_closed', actor: d.actor, note: d.note } });
  if (d.alert !== false) await tell(order, `Dispute closed on order ${order.ref}`, [d.note]);
}

async function tell(order: OrderRef, subject: string, lines: string[]): Promise<void> {
  const ctx = await loadMerchantContext(order.accountId);
  await notifyMerchantAlert(ctx, subject, lines, {
    href: `${env.appUrl}/dashboard/orders/${order.id}`,
    label: 'Open the order',
  }).catch(() => false);
}
