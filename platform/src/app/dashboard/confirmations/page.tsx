import Link from 'next/link';
import type { Metadata } from 'next';
import type { ConfirmationStatus } from '@prisma/client';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { expireOverdue } from '@/lib/confirmation/service';
import { prettyMethod } from '@/lib/notifier';
import { EmptyState, PageHeader } from '@/components/ui';
import { ConfirmationBadge } from './badge';

export const metadata: Metadata = { title: 'Confirmations' };
export const dynamic = 'force-dynamic';

const TABS: { key: string; label: string; statuses: ConfirmationStatus[] }[] = [
  { key: 'review', label: 'Needs review', statuses: ['SUBMITTED', 'UNDER_REVIEW'] },
  { key: 'pending', label: 'Pending', statuses: ['AWAITING_SUBMISSION'] },
  { key: 'submitted', label: 'Submitted', statuses: ['SUBMITTED'] },
  { key: 'under_review', label: 'Under review', statuses: ['UNDER_REVIEW'] },
  { key: 'info', label: 'Info requested', statuses: ['INFO_REQUESTED'] },
  { key: 'approved', label: 'Approved', statuses: ['APPROVED'] },
  { key: 'rejected', label: 'Rejected', statuses: ['REJECTED'] },
  { key: 'expired', label: 'Expired', statuses: ['EXPIRED'] },
];

export default async function ConfirmationsPage(props: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const searchParams = await props.searchParams;
  const { account } = await requireTenant();
  await expireOverdue(account.id);

  const tab = TABS.find((t) => t.key === searchParams.status) ?? TABS[0];
  const q = (searchParams.q ?? '').trim().slice(0, 64);
  const [rows, counts] = await Promise.all([
    prisma.paymentConfirmation.findMany({
      where: {
        accountId: account.id,
        status: { in: tab.statuses },
        ...(q
          ? {
              OR: [
                { order: { paymentId: { equals: q.toUpperCase() } } },
                { order: { ref: { equals: q.toUpperCase() } } },
                { order: { buyerEmail: { contains: q, mode: 'insensitive' } } },
                { order: { paymentReference: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: { order: { select: { paymentId: true, ref: true, buyerName: true, buyerEmail: true, amountCents: true, currency: true, paymentMethod: true, paymentReference: true, riskLevel: true } } },
    }),
    prisma.paymentConfirmation.groupBy({ by: ['status'], where: { accountId: account.id }, _count: true }),
  ]);
  const count = (statuses: ConfirmationStatus[]) =>
    counts.filter((c) => statuses.includes(c.status)).reduce((n, c) => n + c._count, 0);

  return (
    <>
      <PageHeader
        title="Confirmations"
        description="Every payment a buyer has to confirm by hand, in one place. Approving marks the order paid; nothing here is approved automatically."
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/dashboard/confirmations?status=${t.key}`}
            className={`chip ${t.key === tab.key ? 'border-mint/50 bg-mint/10 text-mint' : ''}`}
            aria-current={t.key === tab.key ? 'page' : undefined}
          >
            {t.label} <span className="tabular-nums text-ink-400">{count(t.statuses)}</span>
          </Link>
        ))}
      </div>

      <form className="mb-4 flex gap-2">
        <input type="hidden" name="status" value={tab.key} />
        <input name="q" defaultValue={q} placeholder="Payment ID, order, email or reference" aria-label="Search confirmations" className="input max-w-sm" />
        <button className="btn-ghost">Search</button>
      </form>

      {rows.length ? (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-ink-400">
              <tr className="border-b border-ink-600/70">
                <th className="px-4 py-3 font-medium">Payment ID</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Evidence</th>
                <th className="px-4 py-3 font-medium">Submitted</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-ink-700/60 last:border-0 hover:bg-ink-800/40">
                  <td className="px-4 py-3">
                    <Link href={`/dashboard/confirmations/${c.id}`} className="font-mono text-mint hover:underline">
                      {c.order.paymentId ?? c.order.ref}
                    </Link>
                    <div className="text-xs text-ink-400">{c.order.ref}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-ink-100">{c.order.buyerName}</div>
                    <div className="text-xs text-ink-400">{c.order.buyerEmail}</div>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatMoney(c.order.amountCents, c.order.currency)}</td>
                  <td className="px-4 py-3">{prettyMethod(c.order.paymentMethod ?? '')}</td>
                  <td className="px-4 py-3 text-xs">
                    {c.order.paymentReference ? <div className="max-w-[180px] truncate font-mono text-ink-200">{c.order.paymentReference}</div> : null}
                    {c.channelsOpened.length ? <div className="text-ink-400">Opened {c.channelsOpened.join(', ')}</div> : null}
                    {c.order.riskLevel === 'high' ? <div className="text-red-300">High risk</div> : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-300">{c.submittedAt ? c.submittedAt.toISOString().slice(0, 16).replace('T', ' ') : '—'}</td>
                  <td className="px-4 py-3">
                    <ConfirmationBadge status={c.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="Nothing here" description={q ? 'No confirmation matches that search.' : `No confirmations are ${tab.label.toLowerCase()} right now.`} />
      )}
    </>
  );
}
