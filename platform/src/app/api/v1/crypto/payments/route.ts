import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest } from '@/lib/api-keys';
import { describeCryptoPayment } from '@/lib/orbit/api';
import { whereOf, type CryptoFilter } from '@/lib/orbit/payments';

export const dynamic = 'force-dynamic';

const STATES: Record<string, CryptoFilter> = { all: '', paid: 'paid', confirming: 'confirming', waiting: 'waiting', to_check: 'review' };

/** Orders paid, or being paid, in crypto: newest first. */
export async function GET(request: Request) {
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');

  const url = new URL(request.url);
  const show = url.searchParams.get('state') ?? 'all';
  if (!(show in STATES)) return apiError(`state must be one of ${Object.keys(STATES).join(', ')}.`, 400, 'bad_request');
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50));
  const cursor = url.searchParams.get('starting_after');

  const orders = await prisma.order.findMany({
    where: whereOf(caller.accountId, STATES[show], ''),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    include: { cryptoSessions: { include: { transfer: true } } },
  });
  const ledger = await prisma.cryptoLedgerEntry.findMany({
    where: { accountId: caller.accountId, orderId: { in: orders.map((o) => o.id) } },
    orderBy: { createdAt: 'asc' },
  });

  return Response.json({
    data: orders.map((o) => ({ order_id: o.id, ...describeCryptoPayment(o, o.cryptoSessions, ledger.filter((l) => l.orderId === o.id)) })),
    has_more: orders.length === limit,
    next_cursor: orders.length === limit ? orders[orders.length - 1].id : null,
  });
}
