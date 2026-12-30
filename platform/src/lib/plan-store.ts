import 'server-only';
import { z } from 'zod';
import type { Order, Prisma, Product } from '@prisma/client';
import { prisma } from './db';
import { PLAN_PRICING, PLANS } from './entitlements';
import { env } from './env';
import { loadMerchantContext } from './gateway/context';
import { resolveMethods } from './gateway/resolve';
import { letter } from './letter';
import { sendEmail } from './notifier';
import { formatMoney } from './money';
import { createPaymentLink, linkUrl } from './payment-links';
import { takesPayments } from './receiving';

/**
 * Plans sold through MethodePay's own store.
 *
 * PLAN_STORE_SLUG names the store that sells them. Buying a plan is then an
 * ordinary payment link in that store, paid with the methods it has switched
 * on and settled to its own accounts. The paid order starts the plan. Nothing
 * renews by itself: the merchant gets an email before the end and pays again.
 */
type PaidTier = keyof typeof PLAN_PRICING;
type Interval = 'month' | 'year';

const DAY = 86_400_000;
/** Days a store keeps taking payments after its plan ends. */
export const GRACE_DAYS = 3;
const SOURCE = 'plan_order';

const planSchema = z.object({
  plan: z.object({ accountId: z.string().min(1), tier: z.enum(['STARTER', 'PROFESSIONAL', 'AGENCY']), interval: z.enum(['month', 'year']) }),
});

const planOf = (metadata: unknown) => {
  const parsed = planSchema.safeParse(metadata);
  return parsed.success ? parsed.data.plan : null;
};

const planStore = () => prisma.account.findUnique({ where: { slug: env.planStoreSlug } });

/** The same day in another month, or that month's last day when it is shorter. */
export const addPeriod = (from: Date, interval: Interval, times = 1) => {
  const end = new Date(from);
  end.setUTCMonth(end.getUTCMonth() + (interval === 'year' ? 12 : 1) * times);
  // 29 January plus a month would run over into March: step back to the end of February.
  if (end.getUTCDate() !== from.getUTCDate()) end.setUTCDate(0);
  return end;
};

const day = (d: Date) => d.toISOString().slice(0, 10);

/** True when the cheapest plan can be paid for: the selling store is open and has a way to pay. */
export async function plansOnSale(): Promise<boolean> {
  const store = await planStore();
  if (!store || store.suspendedAt || !takesPayments(store)) return false;
  const cheapest = { priceCents: PLAN_PRICING.STARTER.month, currency: 'USD' } as Product;
  return resolveMethods(await loadMerchantContext(store.id), cheapest).length > 0;
}

/** Opens (or reuses) the payment link for one plan, in the store that sells them. */
export async function openPlanLink(accountId: string, tier: PaidTier, interval: Interval, email: string) {
  const store = await planStore();
  if (!store || store.suspendedAt || store.planTier === 'FREE') return { error: 'Plans are not on sale right now. Please contact support.' };
  if (store.id === accountId) return { error: 'This is the store that sells the plans, so it does not need one.' };

  const amountCents = PLAN_PRICING[tier][interval];
  const externalId = `plan:${accountId}:${tier}:${interval}`;
  const open = await prisma.paymentLink.findFirst({
    where: { accountId: store.id, externalId, amountCents, archivedAt: null, expiresAt: { gt: new Date(Date.now() + DAY) }, product: { orders: { none: {} } } },
    orderBy: { createdAt: 'desc' },
  });
  const link =
    open ??
    (await createPaymentLink(store.id, {
      title: `MethodePay ${PLANS[tier].label}, 1 ${interval}`,
      description: `The ${PLANS[tier].label} plan for your store. It starts as soon as your payment is confirmed.`,
      amountCents,
      currency: 'USD',
      methods: [],
      customerName: null,
      customerEmail: email || null,
      externalId,
      metadata: { plan: { accountId, tier, interval } },
      backUrl: `${env.appUrl}/dashboard/billing?upgraded=1`,
      singleUse: true,
      maxUses: null,
      expiresAt: new Date(Date.now() + 3 * DAY),
    }));
  return { link };
}

export async function createStorePlanCheckout(accountId: string, tier: PaidTier, interval: Interval, email: string): Promise<{ url?: string; error?: string }> {
  const { link, error } = await openPlanLink(accountId, tier, interval, email);
  return link ? { url: linkUrl(env.checkoutUrl, link.token) } : { error };
}

/** Orders for plans, in the store that sells them. One store's when an account is given. */
export const planOrdersWhere = (accountId?: string): Prisma.OrderWhereInput => ({
  account: { slug: env.planStoreSlug || '-' },
  product: { paymentLink: { externalId: { startsWith: accountId ? `plan:${accountId}:` : 'plan:' } } },
});

/** The ways plans can be paid right now, and the WhatsApp number among them. */
export async function planPaymentWays(priceCents: number): Promise<{ whatsapp: string | null; others: string[] }> {
  const store = await planStore();
  if (!store || store.suspendedAt || !takesPayments(store)) return { whatsapp: null, others: [] };
  const methods = resolveMethods(await loadMerchantContext(store.id), { priceCents, currency: 'USD' } as Product);
  return {
    whatsapp: methods.find((m) => m.key === 'whatsapp')?.chat?.number || null,
    others: methods.filter((m) => m.key !== 'whatsapp').map((m) => m.label),
  };
}

/** What the merchant sends: enough to find the order and the store without asking. */
export function planMessage(order: Pick<Order, 'ref' | 'amountCents' | 'currency' | 'buyerEmail'>, plan: { tier: PaidTier; interval: Interval }, store: { name: string; slug: string }): string {
  return [
    'Hello! I want to pay for my MethodePay plan.',
    '',
    `Order: ${order.ref}`,
    `Plan: ${PLANS[plan.tier].label}, 1 ${plan.interval}`,
    `Amount: ${formatMoney(order.amountCents, order.currency)}`,
    `Store: ${store.name} (${store.slug})`,
    `Email: ${order.buyerEmail}`,
    '',
    'Please tell me how to pay.',
  ].join('\n');
}

export async function planOrder(orderId: string) {
  if (!env.planStoreSlug) return null;
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, status: true, account: { select: { slug: true } }, product: { select: { paymentLink: { select: { metadata: true } } } } },
  });
  // Only links made in the plan store count: any other store can write what it likes in its metadata.
  if (!order || order.account.slug !== env.planStoreSlug) return null;
  const plan = planOf(order.product.paymentLink?.metadata);
  return plan ? { order, plan } : null;
}

const duplicate = (error: unknown) => (error as { code?: string } | null)?.code === 'P2002';

/** One change at a time per store, so two payments landing together both count. */
async function lockAccount(tx: Prisma.TransactionClient, accountId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`select id from accounts where id = ${accountId} for update`;
  return rows.length > 0;
}

/** Starts or extends the plan a paid order bought. Safe to call again: each order counts once. */
export async function startPaidPlan(orderId: string): Promise<boolean> {
  const found = await planOrder(orderId);
  if (!found || found.order.status !== 'PAID') return false;
  const { accountId, tier, interval } = found.plan;
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.processedEvent.create({ data: { source: SOURCE, externalId: orderId } });
      if (!(await lockAccount(tx, accountId))) return false;
      const now = new Date();
      const current = await tx.billingSubscription.findUnique({ where: { accountId } });
      let from = now;
      if (current?.provider === 'store' && current.tier !== 'FREE' && current.currentPeriodEnd && current.currentPeriodEnd > now) {
        // Days already paid for are kept; on another plan they are worth their price there.
        const left = current.currentPeriodEnd.getTime() - now.getTime();
        from = new Date(now.getTime() + left * (PLAN_PRICING[current.tier].month / PLAN_PRICING[tier].month));
      }
      const data = { provider: 'store', tier, interval, status: 'ACTIVE' as const, currentPeriodEnd: addPeriod(from, interval), cancelAtPeriodEnd: true };
      await tx.billingSubscription.upsert({ where: { accountId }, create: { accountId, ...data }, update: data });
      await tx.account.update({ where: { id: accountId }, data: { planTier: tier, trialEndsAt: null } });
      // A preview may show any design; the plan decides which ones stay.
      await tx.checkoutProfile.updateMany({ where: { accountId, design: { notIn: [...PLANS[tier].designs] } }, data: { design: 'CLASSIC' } });
      return true;
    });
  } catch (error) {
    if (duplicate(error)) return false;
    throw error;
  }
}

/** Takes back the period a refunded plan order had added. */
export async function undoRefundedPlan(orderId: string): Promise<boolean> {
  const found = await planOrder(orderId);
  if (!found || found.order.status !== 'REFUNDED') return false;
  const { accountId, tier, interval } = found.plan;
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.processedEvent.create({ data: { source: 'plan_refund', externalId: orderId } });
      // Never started: make sure it never does.
      const started = await tx.processedEvent.findUnique({ where: { source_externalId: { source: SOURCE, externalId: orderId } } });
      if (!started) {
        await tx.processedEvent.create({ data: { source: SOURCE, externalId: orderId } });
        return false;
      }
      if (!(await lockAccount(tx, accountId))) return false;
      const current = await tx.billingSubscription.findUnique({ where: { accountId } });
      // Since moved to another plan: that one was paid for separately.
      if (current?.provider !== 'store' || current.tier !== tier || !current.currentPeriodEnd) return false;
      const end = addPeriod(current.currentPeriodEnd, interval, -1);
      const over = end.getTime() <= Date.now() + DAY;
      await tx.billingSubscription.update({ where: { accountId }, data: over ? { currentPeriodEnd: new Date(), tier: 'FREE', status: 'CANCELED' } : { currentPeriodEnd: end } });
      if (over) await tx.account.update({ where: { id: accountId }, data: { planTier: 'FREE' } });
      return true;
    });
  } catch (error) {
    if (duplicate(error)) return false;
    throw error;
  }
}

/** Housekeeping: starts plans a crash left waiting, reminds before the end, and ends plans that ran out. */
export async function sweepStorePlans(now = new Date()): Promise<{ started: number; reminded: number; ended: number }> {
  const result = { started: 0, reminded: 0, ended: 0 };
  if (!env.planStoreSlug) return result;

  const paid = await prisma.order.findMany({
    where: { account: { slug: env.planStoreSlug }, status: 'PAID', updatedAt: { gte: new Date(now.getTime() - 7 * DAY) }, product: { paymentLink: { externalId: { startsWith: 'plan:' } } } },
    select: { id: true },
    take: 500,
  });
  const done = new Set((await prisma.processedEvent.findMany({ where: { source: SOURCE, externalId: { in: paid.map((o) => o.id) } }, select: { externalId: true } })).map((e) => e.externalId));
  for (const order of paid) if (!done.has(order.id) && (await startPaidPlan(order.id).catch(() => false))) result.started += 1;

  const ending = await prisma.billingSubscription.findMany({
    where: { provider: 'store', tier: { not: 'FREE' }, currentPeriodEnd: { lte: new Date(now.getTime() + 7 * DAY) } },
    include: { account: { select: { name: true, memberships: { where: { role: 'OWNER' }, select: { user: { select: { email: true } } }, take: 1, orderBy: { createdAt: 'asc' } } } } },
    take: 500,
  });
  for (const sub of ending) {
    const end = sub.currentPeriodEnd!;
    const over = end.getTime() + GRACE_DAYS * DAY <= now.getTime();
    if (over) {
      // Checked again as it is written: a payment may have landed since the read.
      const ended = await prisma.$transaction(async (tx) => {
        if (!(await lockAccount(tx, sub.accountId))) return false;
        const { count } = await tx.billingSubscription.updateMany({ where: { id: sub.id, provider: 'store', currentPeriodEnd: end }, data: { tier: 'FREE', status: 'CANCELED' } });
        if (count) await tx.account.update({ where: { id: sub.accountId }, data: { planTier: 'FREE', trialEndsAt: null } });
        return count > 0;
      });
      if (!ended) continue;
      result.ended += 1;
    }
    const stage = over ? 'ended' : end <= now ? 'due' : end.getTime() - now.getTime() <= DAY ? '1' : '7';
    const to = sub.account.memberships[0]?.user.email;
    if (!to) continue;
    try {
      await prisma.processedEvent.create({ data: { source: 'plan_reminder', externalId: `${sub.id}:${end.getTime()}:${stage}` } });
    } catch {
      continue;
    }
    const label = PLANS[sub.tier].label;
    const title = over ? 'Your store has stopped taking payments' : end <= now ? 'Your MethodePay plan has ended' : `Your MethodePay plan ends on ${day(end)}`;
    const text = over
      ? 'Your plan ended and was not renewed, so your checkouts now show as a preview. Your products, links and orders are all still there. Choose a plan to take payments again.'
      : end <= now
        ? `Your ${label} plan ended on ${day(end)}. Your store keeps taking payments for ${GRACE_DAYS} days after that. Renew before then to avoid a break.`
        : `Your ${label} plan does not renew by itself. Renew before it ends to keep taking payments. Any days left are added on top.`;
    const sent = await sendEmail({ to, fromName: 'MethodePay', subject: title, html: letter(title, text, { label: 'Choose a plan', url: `${env.appUrl}/dashboard/billing` }) }).catch(() => false);
    if (sent) result.reminded += 1;
  }
  return result;
}
