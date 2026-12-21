import Link from 'next/link';
import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { LINK_STATUS_LABEL, linkStatus, type LinkStatus } from '@/lib/payment-links';
import { EmptyState, PageHeader, Section } from '@/components/ui';
import { Icon } from '@/components/dash-icons';

export const metadata: Metadata = { title: 'Payment links' };
export const dynamic = 'force-dynamic';

const TONE: Record<LinkStatus, string> = {
  active: 'border-mint/40 bg-mint/10 text-mint',
  paid: 'border-[#7c5cff]/40 bg-[#7c5cff]/10 text-[#5b3fd0]',
  expired: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  archived: 'border-ink-500 bg-ink-700/40 text-ink-300',
};

export default async function LinksPage(props: { searchParams: Promise<{ status?: string }> }) {
  const searchParams = await props.searchParams;
  const { account } = await requireTenant();
  const links = await prisma.paymentLink.findMany({
    where: { accountId: account.id },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const paid = links.length
    ? await prisma.order.groupBy({
        by: ['productId'],
        where: { productId: { in: links.map((l) => l.productId) }, status: 'PAID' },
        _count: { _all: true },
      })
    : [];
  const paidBy = new Map(paid.map((p) => [p.productId, p._count._all]));
  const rows = links.map((l) => ({ ...l, paidCount: paidBy.get(l.productId) ?? 0, status: linkStatus(l, paidBy.get(l.productId) ?? 0) }));
  const filter = (['active', 'paid', 'expired', 'archived'] as LinkStatus[]).find((s) => s === searchParams.status);
  const shown = filter ? rows.filter((r) => r.status === filter) : rows;

  return (
    <>
      <PageHeader
        title="Payment links"
        description="Ask for any amount without creating a product: send the link by email, WhatsApp or invoice and the customer pays on your checkout."
        action={
          <Link href="/dashboard/links/new" className="btn-primary">
            <Icon.plus className="h-4 w-4" />
            New payment link
          </Link>
        }
      />

      {links.length ? (
        <div className="mb-5 flex flex-wrap gap-2">
          {[undefined, 'active', 'paid', 'expired', 'archived'].map((s) => {
            const on = s === filter;
            const count = s ? rows.filter((r) => r.status === s).length : rows.length;
            return (
              <Link
                key={s ?? 'all'}
                href={s ? `/dashboard/links?status=${s}` : '/dashboard/links'}
                aria-current={on ? 'true' : undefined}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${on ? 'border-mint/50 bg-mint/10 text-mint' : 'border-ink-600 bg-ink-800/60 text-ink-300 hover:text-white'}`}
              >
                {s ? LINK_STATUS_LABEL[s as LinkStatus] : 'All'} · {count}
              </Link>
            );
          })}
        </div>
      ) : null}

      <Section>
        {shown.length === 0 ? (
          <EmptyState
            title={links.length ? 'No links with that status' : 'No payment links yet'}
            description={links.length ? 'Pick another filter.' : 'Create one for a custom quote, an invoice or a deposit. It takes under a minute.'}
            action={
              links.length ? undefined : (
                <Link href="/dashboard/links/new" className="btn-primary">
                  Create your first link
                </Link>
              )
            }
          />
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="border-b border-ink-600/70">
                <tr>
                  <th scope="col" className="table-head">Payment</th>
                  <th scope="col" className="table-head">Customer</th>
                  <th scope="col" className="table-head">Status</th>
                  <th scope="col" className="table-head">Expires</th>
                  <th scope="col" className="table-head text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-600/50">
                {shown.map((l) => (
                  <tr key={l.id} className="transition hover:bg-ink-900">
                    <td className="table-cell">
                      <Link href={`/dashboard/links/${l.id}`} className="block font-medium text-white hover:underline">
                        {l.title}
                      </Link>
                      <span className="block text-xs text-ink-400">
                        {l.externalId ? `${l.externalId} · ` : ''}
                        {l.singleUse ? 'One payment' : `Reusable · ${l.paidCount}${l.maxUses ? ` of ${l.maxUses}` : ''} paid`}
                      </span>
                    </td>
                    <td className="table-cell text-ink-300">{l.customerEmail ?? <span className="text-ink-400">Anyone with the link</span>}</td>
                    <td className="table-cell">
                      <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONE[l.status]}`}>{LINK_STATUS_LABEL[l.status]}</span>
                    </td>
                    <td className="table-cell text-xs text-ink-400">
                      {l.expiresAt ? l.expiresAt.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'Never'}
                    </td>
                    <td className="table-cell text-right font-medium tabular-nums text-white">{formatMoney(l.amountCents, l.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
