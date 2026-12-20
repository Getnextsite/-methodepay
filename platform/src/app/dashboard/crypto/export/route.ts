import { requireTenant } from '@/lib/tenancy';
import { paidCryptoRows } from '@/lib/orbit/payments';
import { csvCell, isoDay } from '@/lib/reports-period';
import { decimalString } from '@/lib/money';

export const dynamic = 'force-dynamic';

/** Paid crypto orders of the last 12 months, with what arrived and where to see it. */
export async function GET() {
  const { account } = await requireTenant();
  const rows = await paidCryptoRows(account.id, new Date(Date.now() - 365 * 86_400_000));
  const lines = [['paid_at_utc', 'order_ref', 'buyer_email', 'order_currency', 'order_amount', 'coin', 'network', 'coin_amount', 'transaction_id', 'transaction_url'].join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.paidAt.toISOString().replace('T', ' ').slice(0, 19), r.ref, r.buyerEmail, r.currency, decimalString(r.amountCents, r.currency),
        r.crypto?.coin ?? '', r.crypto?.networkName ?? '', r.crypto?.amount ?? '', r.txid ?? '', r.url ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  // A byte-order mark so Excel opens accented names correctly.
  return new Response('\uFEFF' + lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="methodepay-${account.slug}-crypto-${isoDay(new Date())}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
