import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest } from '@/lib/api-keys';
import { decimalString } from '@/lib/money';
import { orbitNetwork } from '@/lib/orbit/registry';
import { shownTxid } from '@/lib/orbit/slots';
import { fromUnits } from '@/lib/orbit/units';
import type { ChainId } from '@/lib/chain/verify';

export const dynamic = 'force-dynamic';

/**
 * Every confirmed crypto payment and checked refund, oldest first, one line per transaction. Lines
 * are never changed or removed, so an accounting import can resume from the
 * last id it saw.
 */
export async function GET(request: Request) {
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');

  const url = new URL(request.url);
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 100) || 100));
  const cursor = url.searchParams.get('starting_after');
  const since = url.searchParams.get('since');
  const from = since ? new Date(since) : null;
  if (from && Number.isNaN(from.getTime())) return apiError('since must be a date, such as 2026-12-01.', 400, 'bad_request');

  const where: Prisma.CryptoLedgerEntryWhereInput = { accountId: caller.accountId, ...(from ? { createdAt: { gte: from } } : {}) };
  const lines = await prisma.cryptoLedgerEntry.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
  });
  const refs = new Map(
    (await prisma.order.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.orderId))] }, accountId: caller.accountId }, select: { id: true, ref: true } })).map((o) => [o.id, o.ref]),
  );

  return Response.json({
    data: lines.map((l) => {
      const net = orbitNetwork(l.network as ChainId);
      const txid = shownTxid(l.network, l.txid);
      const refund = l.units.isNegative();
      const sign = refund ? '-' : '';
      return {
        id: l.id,
        kind: refund ? 'refund' : 'payment',
        at: l.createdAt.toISOString(),
        order_ref: refs.get(l.orderId) ?? null,
        coin: l.coin,
        network: l.network,
        network_name: net.name,
        // Negative for a refund.
        amount: sign + fromUnits(BigInt(l.units.abs().toFixed(0)), l.decimals),
        address: l.address,
        txid,
        explorer_url: net.explorerTx + txid,
        // The share of the order's value this payment stands for, and the rate it was quoted at ("" if none was).
        value: sign + decimalString(Math.abs(l.fiatCents), l.currency),
        currency: l.currency,
        rate: l.rate || null,
      };
    }),
    has_more: lines.length === limit,
    next_cursor: lines.length === limit ? lines[lines.length - 1].id : null,
  });
}
