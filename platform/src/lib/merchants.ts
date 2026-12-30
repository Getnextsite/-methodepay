import 'server-only';
import type { PlanTier, Prisma } from '@prisma/client';
import { auditRow } from './audit';
import { prisma } from './db';
import { PLANS } from './entitlements';
import { env } from './env';
import { markCancelled, markPaid, markRefunded } from './orders';
import { planOrder, planOrdersWhere } from './plan-store';
import { takesPayments } from './receiving';

/**
 * The owner's view of the merchants: who they are, what they pay MethodePay,
 * and whether their store is open. Callers check requirePlatformAdmin() first.
 * Every change is written to that store's audit log with who made it and why.
 * Buyers' details are never read here.
 */
const DAY = 86_400_000;
const OPEN = ['PENDING', 'AWAITING_VERIFICATION'] as const;

export const MERCHANT_FILTERS = ['all', 'plan', 'none', 'suspended'] as const;
export type MerchantFilter = (typeof MERCHANT_FILTERS)[number];

const filterWhere: Record<MerchantFilter, Prisma.AccountWhereInput> = {
  all: {},
  plan: { planTier: { not: 'FREE' }, suspendedAt: null },
  none: { planTier: 'FREE', suspendedAt: null },
  suspended: { suspendedAt: { not: null } },
};

const owner = { where: { role: 'OWNER' as const }, orderBy: { createdAt: 'asc' as const }, take: 1, select: { user: { select: { email: true, name: true, lastLoginAt: true } } } };

type Money = { currency: string; cents: number; count: number };
const money = (rows: { currency: string; _count: { _all: number }; _sum: { amountCents: number | null } }[]): Money[] =>
  rows.map((r) => ({ currency: r.currency, cents: r._sum.amountCents ?? 0, count: r._count._all })).sort((a, b) => b.cents - a.cents);

export async function merchantOverview(now = new Date()) {
  const since = new Date(now.getTime() - 30 * DAY);
  const [total, joined, onPlan, suspended, waiting, paid, ending] = await Promise.all([
    prisma.account.count(),
    prisma.account.count({ where: { createdAt: { gte: since } } }),
    prisma.account.count({ where: filterWhere.plan }),
    prisma.account.count({ where: filterWhere.suspended }),
    prisma.order.count({ where: { ...planOrdersWhere(), status: { in: [...OPEN] } } }),
    prisma.order.groupBy({ by: ['currency'], where: { ...planOrdersWhere(), status: 'PAID', events: { some: { type: 'paid', createdAt: { gte: since } } } }, _count: { _all: true }, _sum: { amountCents: true } }),
    prisma.billingSubscription.findMany({
      where: { tier: { not: 'FREE' }, cancelAtPeriodEnd: true, currentPeriodEnd: { lte: new Date(now.getTime() + 7 * DAY) } },
      orderBy: { currentPeriodEnd: 'asc' },
      take: 20,
      select: { tier: true, currentPeriodEnd: true, account: { select: { id: true, name: true } } },
    }),
  ]);
  return { total, joined, onPlan, suspended, waiting, paid: money(paid), ending };
}

export async function listMerchants(opts: { query: string; filter: MerchantFilter; page: number; perPage: number }) {
  const contains = { contains: opts.query, mode: 'insensitive' as const };
  const where: Prisma.AccountWhereInput = {
    AND: [filterWhere[opts.filter], opts.query ? { OR: [{ name: contains }, { slug: contains }, { memberships: { some: { role: 'OWNER', user: { email: contains } } } }] } : {}],
  };
  const [accounts, total] = await Promise.all([
    prisma.account.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: opts.perPage,
      skip: (opts.page - 1) * opts.perPage,
      include: { memberships: owner, subscription: { select: { currentPeriodEnd: true } }, _count: { select: { products: { where: { linkOnly: false } }, paymentLinks: true } } },
    }),
    prisma.account.count({ where }),
  ]);
  const sales = await prisma.order.groupBy({
    by: ['accountId', 'currency'],
    where: { accountId: { in: accounts.map((a) => a.id) }, status: 'PAID', createdAt: { gte: new Date(Date.now() - 30 * DAY) } },
    _count: { _all: true },
    _sum: { amountCents: true },
  });
  return {
    total,
    rows: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      slug: a.slug,
      plan: a.planTier,
      createdAt: a.createdAt,
      state: stateOf(a),
      email: a.memberships[0]?.user.email ?? '',
      ends: a.planTier === 'FREE' ? a.trialEndsAt : (a.subscription?.currentPeriodEnd ?? null),
      products: a._count.products,
      links: a._count.paymentLinks,
      sales: money(sales.filter((s) => s.accountId === a.id)),
    })),
  };
}

export type MerchantState = 'open' | 'preview' | 'suspended';
const stateOf = (a: { suspendedAt: Date | null; planTier: PlanTier; trialEndsAt: Date | null }): MerchantState => (a.suspendedAt ? 'suspended' : takesPayments(a) ? 'open' : 'preview');

export async function merchantDetail(id: string) {
  const account = await prisma.account.findUnique({
    where: { id },
    include: { memberships: owner, subscription: true, _count: { select: { products: { where: { linkOnly: false } }, paymentLinks: true, memberships: true } } },
  });
  if (!account) return null;
  const [sales, methods, planOrders, history] = await Promise.all([
    prisma.order.groupBy({ by: ['currency'], where: { accountId: id, status: 'PAID' }, _count: { _all: true }, _sum: { amountCents: true } }),
    prisma.paymentMethodConfig.count({ where: { accountId: id, enabled: true } }),
    listPlanOrders({ accountId: id, take: 20 }),
    prisma.auditLog.findMany({ where: { accountId: id, action: { startsWith: 'platform.' } }, orderBy: { createdAt: 'desc' }, take: 20 }),
  ]);
  return { account, state: stateOf(account), owner: account.memberships[0]?.user ?? null, sales: money(sales), methods, planOrders, history, sellsPlans: account.slug === env.planStoreSlug };
}

/** Plan orders, the ones waiting for a decision first when asked for. */
export async function listPlanOrders(opts: { accountId?: string; open?: boolean; take?: number }) {
  const orders = await prisma.order.findMany({
    where: { ...planOrdersWhere(opts.accountId), ...(opts.open === undefined ? {} : { status: opts.open ? { in: [...OPEN] } : { notIn: [...OPEN] } }) },
    orderBy: { createdAt: 'desc' },
    take: opts.take ?? 100,
    select: {
      id: true, ref: true, status: true, amountCents: true, currency: true, paymentMethod: true, paymentReference: true, txid: true, buyerEmail: true, buyerPhone: true, createdAt: true,
      product: { select: { name: true, paymentLink: { select: { externalId: true } } } },
    },
  });
  // The store a plan is for is part of the reference the link was made with.
  const idOf = (o: (typeof orders)[number]) => o.product.paymentLink?.externalId?.split(':')[1] ?? '';
  const stores = new Map((await prisma.account.findMany({ where: { id: { in: orders.map(idOf) } }, select: { id: true, name: true, slug: true } })).map((s) => [s.id, s]));
  return orders.map((o) => ({ ...o, plan: o.product.name.replace(/^MethodePay /, ''), store: stores.get(idOf(o)) ?? null }));
}

type Result = { ok: true } | { ok: false; error: string };
const no = (error: string): Result => ({ ok: false, error });

export type PlanDecision = 'approve' | 'cancel' | 'refund';

/** Approve, cancel or record a refund for a plan order. Only orders that sell plans can be touched. */
export async function decidePlanOrder(orderId: string, decision: PlanDecision, actor: string, note: string): Promise<Result> {
  const found = await planOrder(orderId);
  if (!found) return no('That is not a plan order.');
  const { status } = found.order;
  if (!note) return no(decision === 'approve' ? 'Say what you checked, for example “$11 arrived by bank transfer today”.' : 'Say why.');

  if (decision === 'approve') {
    if (status === 'PAID') return no('This order is already approved.');
    if (status !== 'PENDING' && status !== 'AWAITING_VERIFICATION' && status !== 'EXPIRED') return no('This order is closed. Ask the merchant to place a new one.');
    if (!(await prisma.account.count({ where: { id: found.plan.accountId } }))) return no('That store no longer exists.');
    const result = await markPaid(orderId, { actor, note });
    if (!result.ok) return no('Could not approve that order.');
    // Another tab or an automatic confirmation got there first.
    if (result.alreadyPaid) return no('This order is already approved.');
  } else if (decision === 'cancel') {
    if (status !== 'PENDING' && status !== 'AWAITING_VERIFICATION') return no('Only an order that is still waiting can be cancelled.');
    await markCancelled(orderId, actor);
  } else {
    if (status !== 'PAID') return no('Only an approved order can be refunded.');
    await markRefunded(orderId, { actor, reason: note });
  }
  const done = { approve: 'approved', cancel: 'cancelled', refund: 'refunded' }[decision];
  const { ref } = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { ref: true } });
  await prisma.auditLog.createMany({ data: (await prisma.account.count({ where: { id: found.plan.accountId } })) ? [auditRow(found.plan.accountId, actor, { action: `platform.plan.${done}`, target: ref, note: `Plan order ${ref} ${done}: ${note}` })] : [] });
  return { ok: true };
}

/** Sets a plan by hand, up to a date, or ends it. It ends and reminds like a paid one. */
export async function setMerchantPlan(accountId: string, tier: PlanTier, until: Date | null, actor: string, reason: string, now = new Date()): Promise<Result> {
  if (!reason) return no('Say why, for whoever looks at this later.');
  const account = await prisma.account.findUnique({ where: { id: accountId }, select: { slug: true } });
  if (!account) return no('That store no longer exists.');
  if (account.slug === env.planStoreSlug) return no('This store sells the plans, so its own plan stays as it is.');
  if (tier !== 'FREE') {
    if (!until || Number.isNaN(until.getTime())) return no('Pick the day the plan ends.');
    if (until <= now || until.getTime() > now.getTime() + 3 * 366 * DAY) return no('Pick an end date after today and within 3 years.');
  }
  return prisma.$transaction(async (tx) => {
    // The same lock a paid order takes, so the two never overwrite each other.
    await tx.$queryRaw`select id from accounts where id = ${accountId} for update`;
    const current = await tx.billingSubscription.findUnique({ where: { accountId } });
    if (current && current.tier !== 'FREE' && (current.provider === 'stripe' || current.provider === 'freemius')) return no(`This plan is billed by ${current.provider === 'stripe' ? 'Stripe' : 'Freemius'}. Change it there.`);
    const data = tier === 'FREE' ? { tier, status: 'CANCELED' as const, currentPeriodEnd: now } : { provider: 'store', tier, status: 'ACTIVE' as const, currentPeriodEnd: until, cancelAtPeriodEnd: true };
    if (current || tier !== 'FREE') await tx.billingSubscription.upsert({ where: { accountId }, create: { accountId, ...data }, update: data });
    await tx.account.update({ where: { id: accountId }, data: { planTier: tier, trialEndsAt: null } });
    if (tier !== 'FREE') await tx.checkoutProfile.updateMany({ where: { accountId, design: { notIn: [...PLANS[tier].designs] } }, data: { design: 'CLASSIC' } });
    const note = tier === 'FREE' ? `Plan ended: ${reason}` : `Plan set to ${PLANS[tier].label} until ${until!.toISOString().slice(0, 10)}: ${reason}`;
    await tx.auditLog.create({ data: auditRow(accountId, actor, { action: 'platform.plan.set', target: tier, note }) });
    return { ok: true } as Result;
  });
}

export async function setMerchantSuspended(accountId: string, suspend: boolean, actor: string, reason: string): Promise<Result> {
  if (suspend && !reason) return no('Say why, for whoever looks at this later.');
  const account = await prisma.account.findUnique({ where: { id: accountId }, select: { slug: true } });
  if (!account) return no('That store no longer exists.');
  if (suspend && account.slug === env.planStoreSlug) return no('This store sells the plans. Suspending it would stop every merchant from paying you.');
  const { count } = await prisma.account.updateMany({ where: { id: accountId, suspendedAt: suspend ? null : { not: null } }, data: { suspendedAt: suspend ? new Date() : null } });
  if (!count) return no('Nothing changed. Reload the page.');
  await prisma.auditLog.create({ data: auditRow(accountId, actor, { action: suspend ? 'platform.suspended' : 'platform.restored', target: account.slug, note: suspend ? `Store suspended: ${reason}` : `Store restored${reason ? `: ${reason}` : '.'}` }) });
  return { ok: true };
}
