import { orderedName } from '@/lib/items';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { prettyMethod } from '@/lib/notifier';
import { storeCurrency } from '@/lib/customers';
import { PageHeader, Section, StatTile, StatusBadge } from '@/components/ui';

export const metadata: Metadata = { title: 'Customer' };
export const dynamic = 'force-dynamic';

export default async function CustomerPage(props: { params: Promise<{ email: string }> }) {
  const params = await props.params;
  const { account } = await requireTenant();
  const email = decodeURIComponent(params.email).trim();
  if (!email || email.length > 320) notFound();

  const [orders, currency] = await Promise.all([
    prisma.order.findMany({
      where: { accountId: account.id, buyerEmail: { equals: email, mode: 'insensitive' } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { product: { select: { name: true } } },
    }),
    storeCurrency(account.id),
  ]);
  if (orders.length === 0) notFound();

  const latest = orders[0];
  const paid = orders.filter((o) => o.status === 'PAID');
  const paidCents = paid.filter((o) => o.currency === currency).reduce((s, o) => s + o.amountCents, 0);
  const refunded = orders.filter((o) => o.status === 'REFUNDED').length;
  const first = orders[orders.length - 1];
  const fmtDay = (d: Date) => d.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

  return (
    <>
      <p className="mb-3 text-[13px]">
        <Link href="/dashboard/customers" className="text-ink-400 hover:text-white">
          ← Customers
        </Link>
      </p>
      <PageHeader
        title={latest.buyerName}
        description={[latest.buyerEmail, latest.buyerPhone, latest.buyerCountry].filter(Boolean).join(' · ')}
        action={
          <Link href={`/dashboard/orders?q=${encodeURIComponent(latest.buyerEmail)}`} className="btn-ghost">
            Open in orders
          </Link>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile label="Paid" value={formatMoney(paidCents, currency)} hint={`${paid.length} paid order${paid.length === 1 ? '' : 's'}`} tone="good" />
        <StatTile label="Orders" value={String(orders.length)} hint={refunded ? `${refunded} refunded` : 'All time'} />
        <StatTile label="Average order" value={paid.length ? formatMoney(Math.round(paidCents / paid.length), currency) : '—'} />
        <StatTile label="Customer since" value={fmtDay(first.createdAt)} hint={`Last order ${fmtDay(latest.createdAt)}`} />
      </div>

      <Section title="Orders">
        <div className="-mx-5 -my-5 overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead className="border-b border-ink-600/70">
              <tr>
                <th scope="col" className="table-head">Reference</th>
                <th scope="col" className="table-head">Product</th>
                <th scope="col" className="table-head">Method</th>
                <th scope="col" className="table-head">Status</th>
                <th scope="col" className="table-head text-right">Amount</th>
                <th scope="col" className="table-head">Placed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-600/50">
              {orders.map((o) => (
                <tr key={o.id} className="transition hover:bg-ink-900">
                  <td className="table-cell">
                    <Link href={`/dashboard/orders/${o.id}`} className="font-medium text-white hover:underline">
                      {o.ref}
                    </Link>
                  </td>
                  <td className="table-cell text-ink-200">{orderedName(o, o.product.name)}</td>
                  <td className="table-cell text-xs text-ink-300">{o.paymentMethod ? prettyMethod(o.paymentMethod) : '—'}</td>
                  <td className="table-cell">
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="table-cell text-right tabular-nums">{formatMoney(o.amountCents, o.currency)}</td>
                  <td className="table-cell text-xs text-ink-400">{o.createdAt.toISOString().slice(0, 16).replace('T', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
