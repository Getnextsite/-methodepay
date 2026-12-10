import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from './db';

/**
 * Customers are not a table: a customer is everyone who checked out with the
 * same email (case-insensitive) at one store. Deriving them from orders keeps
 * the numbers exact and means there is nothing to keep in sync.
 */

export type CustomerRow = {
  email: string;
  name: string;
  country: string | null;
  orders: number;
  paidOrders: number;
  paidCents: number;
  firstAt: Date;
  lastAt: Date;
};

/** The currency most paid orders were taken in, so totals add like with like. */
export async function storeCurrency(accountId: string): Promise<string> {
  const rows = await prisma.order.groupBy({
    by: ['currency'],
    where: { accountId, status: { in: ['PAID', 'REFUNDED'] } },
    _count: { _all: true },
  });
  return rows.sort((a, b) => b._count._all - a._count._all)[0]?.currency ?? 'USD';
}

export async function listCustomers(
  accountId: string,
  { query, page, perPage }: { query: string; page: number; perPage: number },
): Promise<{ rows: CustomerRow[]; total: number; currency: string }> {
  const currency = await storeCurrency(accountId);
  const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const search = query
    ? Prisma.sql`AND ("buyerEmail" ILIKE ${like} OR "buyerName" ILIKE ${like})`
    : Prisma.empty;

  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<
      {
        email: string;
        name: string;
        country: string | null;
        orders: number;
        paid_orders: number;
        paid_cents: bigint;
        first_at: Date;
        last_at: Date;
      }[]
    >`
      SELECT lower("buyerEmail") AS email,
             (array_agg("buyerName" ORDER BY "createdAt" DESC))[1] AS name,
             (array_agg("buyerCountry" ORDER BY "createdAt" DESC))[1] AS country,
             count(*)::int AS orders,
             count(*) FILTER (WHERE status = 'PAID')::int AS paid_orders,
             coalesce(sum("amountCents") FILTER (WHERE status = 'PAID' AND currency = ${currency}), 0)::bigint AS paid_cents,
             min("createdAt") AS first_at,
             max("createdAt") AS last_at
      FROM orders
      WHERE "accountId" = ${accountId} ${search}
      GROUP BY lower("buyerEmail")
      ORDER BY last_at DESC
      LIMIT ${perPage} OFFSET ${(page - 1) * perPage}
    `,
    prisma.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT lower("buyerEmail"))::int AS n
      FROM orders
      WHERE "accountId" = ${accountId} ${search}
    `,
  ]);

  return {
    currency,
    total: totals[0]?.n ?? 0,
    rows: rows.map((r) => ({
      email: r.email,
      name: r.name,
      country: r.country,
      orders: r.orders,
      paidOrders: r.paid_orders,
      paidCents: Number(r.paid_cents),
      firstAt: r.first_at,
      lastAt: r.last_at,
    })),
  };
}
