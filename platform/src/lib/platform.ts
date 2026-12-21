import 'server-only';
import { notFound, redirect } from 'next/navigation';
import type { Prisma } from '@prisma/client';
import { requireUser, type SessionUser } from './auth';
import type { ChainId } from './chain/networks';
import { CRYPTO_RAILS } from './chain/reconcile';
import { parseChainVerify } from './chain/settings';
import { prisma } from './db';
import { orbitHealth } from './orbit/health';
import { networkPauses } from './orbit/pause';
import { blockHeight, providersFor } from './orbit/providers';
import { ORBIT_NETWORKS } from './orbit/registry';
import { isPlatformAdminId } from './platform-access';

/**
 * The operator's view across every store. Every page and action under
 * /platform calls requirePlatformAdmin() itself: a layout does not protect the
 * pages inside it. Buyers' details are never shown here.
 */

const DAY = 86_400_000;

/** Anyone else is told there is no such page. Two-factor sign-in is required. */
export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isPlatformAdminId(user.id)) notFound();
  const { totpEnabledAt } = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { totpEnabledAt: true } });
  if (!totpEnabledAt) redirect('/dashboard/security');
  return user;
}

export async function platformOverview() {
  const since = new Date(Date.now() - 30 * DAY);
  const [health, pauses, now, confirmed, stores, failing, loose] = await Promise.all([
    orbitHealth(),
    networkPauses(),
    prisma.cryptoPaymentSession.groupBy({
      by: ['network', 'status'],
      where: { OR: [{ status: 'OPEN', watchUntil: { gt: new Date() } }, { status: { in: ['DETECTED', 'PARTIAL', 'REVIEW'] } }] },
      _count: { _all: true },
    }),
    prisma.cryptoPaymentSession.groupBy({ by: ['network'], where: { status: 'CONFIRMED', createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.notificationSettings.findMany({ where: { chainVerify: { path: ['watch'], equals: true }, account: { suspendedAt: null } }, select: { chainVerify: true } }),
    prisma.cryptoScanState.findMany({
      where: { lastError: { not: null }, OR: ORBIT_NETWORKS.map((n) => ({ id: { startsWith: `${n.id}:` } })) },
      orderBy: { lastRunAt: 'desc' },
      take: 20,
    }),
    prisma.cryptoTransfer.count({ where: { sessionId: null, dismissed: false } }),
  ]);
  const count = (network: string, status: string) => now.find((r) => r.network === network && r.status === status)?._count._all ?? 0;
  const networks = ORBIT_NETWORKS.map((n) => ({
    id: n.id,
    name: n.name,
    pause: pauses.get(n.id) ?? null,
    waiting: count(n.id, 'OPEN'),
    confirming: count(n.id, 'DETECTED'),
    partPaid: count(n.id, 'PARTIAL'),
    review: count(n.id, 'REVIEW'),
    paid: confirmed.find((r) => r.network === n.id)?._count._all ?? 0,
  }));
  return {
    health,
    networks,
    storesWatching: stores.map((s) => parseChainVerify(s.chainVerify)).filter((v) => v.enabled && v.watch).length,
    paid: networks.reduce((s, n) => s + n.paid, 0),
    review: networks.reduce((s, n) => s + n.review, 0),
    loose,
    failing: failing.map((f) => {
      const cut = f.id.indexOf(':');
      return { network: f.id.slice(0, cut) as ChainId, address: f.id.slice(cut + 1), error: f.lastError ?? '', lastOkAt: f.lastOkAt, lastRunAt: f.lastRunAt };
    }),
    alertsSet: Boolean(process.env.OPS_ALERT_EMAILS?.trim() || (process.env.OPS_TELEGRAM_BOT_TOKEN && process.env.OPS_TELEGRAM_CHAT_ID)),
  };
}

export async function platformStores(opts: { query: string; page: number; perPage: number }) {
  const where: Prisma.AccountWhereInput = opts.query
    ? { OR: [{ name: { contains: opts.query, mode: 'insensitive' } }, { slug: { contains: opts.query, mode: 'insensitive' } }] }
    : {};
  const [accounts, total] = await Promise.all([
    prisma.account.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: opts.perPage,
      skip: (opts.page - 1) * opts.perPage,
      select: {
        id: true, name: true, slug: true, planTier: true, createdAt: true, suspendedAt: true,
        notificationSettings: { select: { chainVerify: true } },
        _count: { select: { wallets: { where: { active: true, retiredAt: null } } } },
      },
    }),
    prisma.account.count({ where }),
  ]);
  const ids = { in: accounts.map((a) => a.id) };
  const [orders, reviews, loose, last] = await Promise.all([
    prisma.order.groupBy({
      by: ['accountId', 'currency'],
      where: { accountId: ids, status: 'PAID', paymentMethod: { in: [...CRYPTO_RAILS] }, createdAt: { gte: new Date(Date.now() - 30 * DAY) } },
      _count: { _all: true },
      _sum: { amountCents: true },
    }),
    prisma.cryptoPaymentSession.groupBy({ by: ['accountId'], where: { accountId: ids, status: 'REVIEW' }, _count: { _all: true } }),
    prisma.cryptoTransfer.groupBy({ by: ['accountId'], where: { accountId: ids, sessionId: null, dismissed: false }, _count: { _all: true } }),
    prisma.cryptoTransfer.groupBy({ by: ['accountId'], where: { accountId: ids, dismissed: false }, _max: { blockTime: true } }),
  ]);
  return {
    total,
    rows: accounts.map((a) => {
      const verify = parseChainVerify(a.notificationSettings?.chainVerify);
      const mine = orders.filter((o) => o.accountId === a.id);
      const countOf = (list: { accountId: string; _count: { _all: number } }[]) => list.find((r) => r.accountId === a.id)?._count._all ?? 0;
      return {
        id: a.id, name: a.name, slug: a.slug, plan: a.planTier, createdAt: a.createdAt, suspended: Boolean(a.suspendedAt),
        watching: verify.enabled && verify.watch,
        addresses: a._count.wallets,
        paid: mine.reduce((s, o) => s + o._count._all, 0),
        // Per currency: amounts in different currencies are never added up.
        value: mine.map((o) => ({ currency: o.currency, cents: o._sum.amountCents ?? 0 })).sort((x, y) => y.cents - x.cents),
        toCheck: countOf(reviews) + countOf(loose),
        lastFound: last.find((l) => l.accountId === a.id)?._max.blockTime ?? null,
      };
    }),
  };
}

export type SourceCheck = { host: string; ms: number; height: number | null; error: string | null };

/** Ask every source for its newest block, now. Only host names leave here: a paid URL can hold a key. */
export async function checkSources(): Promise<{ id: ChainId; name: string; sources: SourceCheck[] }[]> {
  return Promise.all(
    ORBIT_NETWORKS.map(async (n) => ({
      id: n.id,
      name: n.name,
      sources: await Promise.all(
        providersFor(n.id).map(async (p): Promise<SourceCheck> => {
          const host = p.id.slice(p.id.indexOf(':') + 1);
          const start = Date.now();
          try {
            return { host, height: await blockHeight(n.id, p), ms: Date.now() - start, error: null };
          } catch (e) {
            const text = e instanceof Error ? e.message : String(e);
            const error = /abort|timeout/i.test(text) ? 'No answer in time' : text.replace(/https?:\/\/\S+/g, host).slice(0, 160);
            return { host, height: null, ms: Date.now() - start, error };
          }
        }),
      ),
    })),
  );
}
