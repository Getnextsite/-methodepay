import 'server-only';
import { prisma } from './db';

/**
 * Overview figures for a rolling window and the window before it. Money is
 * counted on the day it arrived (the "paid" event), refunds on the day they
 * happened, and only in the store's main currency.
 */

const DAY = 86_400_000;
export const RANGES = [7, 30, 90, 365] as const;
export type RangeDays = (typeof RANGES)[number];

export function parseRange(raw: string | undefined): RangeDays {
  const n = Number(raw);
  return (RANGES as readonly number[]).includes(n) ? (n as RangeDays) : 30;
}

type Pair = { current: number; previous: number };
export type DayPoint = { date: string; cents: number; previous: number; orders: number };
export type Ranked = { key: string; cents: number; orders: number };
export type Buyer = { email: string; name: string; cents: number; orders: number };

export type Metrics = {
  currency: string;
  days: RangeDays;
  net: Pair;
  gross: Pair;
  refunds: Pair;
  paidOrders: Pair;
  aov: Pair;
  conversion: Pair & { started: number; paid: number };
  series: DayPoint[];
  byMethod: Ranked[];
  byProduct: (Ranked & { name: string })[];
  awaiting: number;
  pending: { cents: number; orders: number };
  topBuyers: Buyer[];
};

function utcDay(d: Date) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export async function loadMetrics(accountId: string, days: RangeDays, now = new Date()): Promise<Metrics> {
  const today = utcDay(now);
  const curStart = new Date(today - (days - 1) * DAY);
  const prevStart = new Date(curStart.getTime() - days * DAY);

  const currencies = await prisma.order.groupBy({
    by: ['currency'],
    where: { accountId, status: { in: ['PAID', 'REFUNDED'] } },
    _count: { _all: true },
  });
  let currency = currencies.sort((a, b) => b._count._all - a._count._all)[0]?.currency;
  if (!currency) {
    const p = await prisma.product.groupBy({ by: ['currency'], where: { accountId }, _count: { _all: true } });
    currency = p.sort((a, b) => b._count._all - a._count._all)[0]?.currency ?? 'USD';
  }

  const [events, started, awaiting] = await Promise.all([
    prisma.orderEvent.findMany({
      where: { type: { in: ['paid', 'refunded'] }, createdAt: { gte: prevStart }, order: { accountId, currency } },
      select: {
        type: true,
        createdAt: true,
        order: { select: { id: true, amountCents: true, paymentMethod: true, productId: true, product: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.order.findMany({
      where: { accountId, createdAt: { gte: prevStart } },
      select: { createdAt: true, status: true, amountCents: true, currency: true },
    }),
    prisma.order.count({ where: { accountId, status: 'AWAITING_VERIFICATION' } }),
  ]);

  const seen = new Set<string>();
  const gross = { current: 0, previous: 0 };
  const refunds = { current: 0, previous: 0 };
  const paidOrders = { current: 0, previous: 0 };
  const series: DayPoint[] = Array.from({ length: days }, (_, i) => ({
    date: new Date(curStart.getTime() + i * DAY).toISOString().slice(0, 10),
    cents: 0,
    previous: 0,
    orders: 0,
  }));
  const methods = new Map<string, Ranked>();
  const products = new Map<string, Ranked & { name: string }>();

  for (const e of events) {
    const key = `${e.type}:${e.order.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cents = e.order.amountCents;
    const isCurrent = e.createdAt >= curStart;
    const bucket = isCurrent ? 'current' : 'previous';
    const index = Math.floor((utcDay(e.createdAt) - (isCurrent ? curStart : prevStart).getTime()) / DAY);

    if (e.type === 'refunded') {
      refunds[bucket] += cents;
      continue;
    }
    gross[bucket] += cents;
    paidOrders[bucket] += 1;
    if (index >= 0 && index < days) {
      if (isCurrent) {
        series[index].cents += cents;
        series[index].orders += 1;
      } else {
        series[index].previous += cents;
      }
    }
    if (isCurrent) {
      const m = e.order.paymentMethod ?? 'other';
      const mr = methods.get(m) ?? { key: m, cents: 0, orders: 0 };
      mr.cents += cents;
      mr.orders += 1;
      methods.set(m, mr);
      const pr = products.get(e.order.productId) ?? { key: e.order.productId, name: e.order.product.name, cents: 0, orders: 0 };
      pr.cents += cents;
      pr.orders += 1;
      products.set(e.order.productId, pr);
    }
  }

  const conv = { current: { started: 0, paid: 0 }, previous: { started: 0, paid: 0 } };
  const pending = { cents: 0, orders: 0 };
  for (const o of started) {
    const isCurrent = o.createdAt >= curStart;
    const b = isCurrent ? conv.current : conv.previous;
    b.started += 1;
    if (o.status === 'PAID' || o.status === 'REFUNDED') b.paid += 1;
    if (isCurrent && o.currency === currency && (o.status === 'PENDING' || o.status === 'AWAITING_VERIFICATION')) {
      pending.cents += o.amountCents;
      pending.orders += 1;
    }
  }

  const buyerRows = await prisma.order.groupBy({
    by: ['buyerEmail'],
    where: { accountId, currency, status: 'PAID', createdAt: { gte: curStart } },
    _sum: { amountCents: true },
    _count: { _all: true },
    orderBy: { _sum: { amountCents: 'desc' } },
    take: 5,
  });
  const names = buyerRows.length
    ? await prisma.order.findMany({
        where: { accountId, buyerEmail: { in: buyerRows.map((b) => b.buyerEmail) } },
        select: { buyerEmail: true, buyerName: true },
        orderBy: { createdAt: 'desc' },
        distinct: ['buyerEmail'],
      })
    : [];
  const topBuyers: Buyer[] = buyerRows.map((b) => ({
    email: b.buyerEmail,
    name: names.find((n) => n.buyerEmail === b.buyerEmail)?.buyerName ?? b.buyerEmail,
    cents: b._sum.amountCents ?? 0,
    orders: b._count._all,
  }));
  const rate = (b: { started: number; paid: number }) => (b.started ? b.paid / b.started : 0);

  return {
    currency,
    days,
    gross,
    refunds,
    net: { current: gross.current - refunds.current, previous: gross.previous - refunds.previous },
    paidOrders,
    aov: {
      current: paidOrders.current ? Math.round(gross.current / paidOrders.current) : 0,
      previous: paidOrders.previous ? Math.round(gross.previous / paidOrders.previous) : 0,
    },
    conversion: {
      current: rate(conv.current),
      previous: rate(conv.previous),
      started: conv.current.started,
      paid: conv.current.paid,
    },
    series,
    byMethod: [...methods.values()].sort((a, b) => b.cents - a.cents),
    byProduct: [...products.values()].sort((a, b) => b.cents - a.cents).slice(0, 5),
    awaiting,
    pending,
    topBuyers,
  };
}
