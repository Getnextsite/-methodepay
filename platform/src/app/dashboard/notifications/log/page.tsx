import type { Metadata } from 'next';
import Link from 'next/link';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { retryDueNotifications } from '@/lib/notifications/outbox';
import { NOTIFY_MAX_ATTEMPTS } from '@/lib/notifications/schedule';
import { EmptyState, PageHeader, Section } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { DeliveryStatus } from '@/components/delivery-status';
import { retryNotificationAction } from '../actions';

export const metadata: Metadata = { title: 'Notification log' };
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;
const STATUSES = ['sent', 'retrying', 'failed', 'pending'] as const;
const CHANNELS = ['email', 'telegram'] as const;

const EVENT_NAMES: Record<string, string> = {
  'order.new': 'New order (to you)',
  'order.payment_reported': 'Payment reported (to you)',
  'order.delivery': 'Order delivered',
  'order.instructions': 'Payment instructions',
  'order.refund': 'Refund',
  'order.shipped': 'Shipped',
  'order.recovery': 'Abandoned checkout reminder',
  'subscription.reminder': 'Renewal reminder',
  'confirmation.rejected': 'Payment rejected',
  'confirmation.info_requested': 'More information requested',
  'store.alert': 'Store alert (to you)',
};

function when(d: Date | null | undefined): string {
  return d ? d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—';
}

export default async function NotificationLogPage(
  props: {
    searchParams: Promise<{ status?: string; channel?: string; page?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const { account, role } = await requireTenant();
  const canRetry = role === 'OWNER' || role === 'ADMIN';
  // Opening the log clears a little of the backlog, like the webhooks page.
  await retryDueNotifications({ accountId: account.id, limit: 3 }).catch(() => {});

  const status = (STATUSES as readonly string[]).includes(searchParams.status ?? '') ? searchParams.status : undefined;
  const channel = (CHANNELS as readonly string[]).includes(searchParams.channel ?? '') ? searchParams.channel : undefined;
  const page = Math.max(1, Number(searchParams.page) || 1);
  const where = { accountId: account.id, ...(status ? { status } : {}), ...(channel ? { channel } : {}) };

  const since = new Date(Date.now() - 7 * 86_400_000);
  const [rows, total, week] = await Promise.all([
    prisma.notificationDelivery.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      select: {
        id: true,
        channel: true,
        event: true,
        recipient: true,
        subject: true,
        status: true,
        attempts: true,
        lastError: true,
        nextAttemptAt: true,
        sentAt: true,
        createdAt: true,
        payloadEnc: true,
      },
    }),
    prisma.notificationDelivery.count({ where }),
    prisma.notificationDelivery.groupBy({
      by: ['status'],
      where: { accountId: account.id, createdAt: { gte: since } },
      _count: true,
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const count = (s: string) => week.find((w) => w.status === s)?._count ?? 0;

  const qs = (patch: Record<string, string | undefined>) => {
    const merged = { status, channel, ...patch };
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return `/dashboard/notifications/log${s ? `?${s}` : ''}`;
  };

  const filter = (label: string, patch: Record<string, string | undefined>, active: boolean) => (
    <Link
      key={label}
      href={qs({ ...patch, page: undefined })}
      className={`rounded-full border px-3 py-1 text-xs ${active ? 'border-mint/50 bg-mint/10 text-mint' : 'border-ink-600 text-ink-300 hover:text-white'}`}
    >
      {label}
    </Link>
  );

  return (
    <>
      <PageHeader
        title="Notification log"
        description={`Every email and Telegram message sent for your store. Failed sends are retried automatically, up to ${NOTIFY_MAX_ATTEMPTS} attempts over about 11 hours, and the same message is never sent twice.`}
        action={
          <Link href="/dashboard/notifications" className="btn-ghost !py-2 !text-xs">
            Notification settings
          </Link>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[
          ['Sent this week', count('sent'), 'text-mint'],
          ['Waiting to retry', count('retrying') + count('pending'), 'text-amber-200'],
          ['Failed this week', count('failed'), 'text-red-300'],
        ].map(([label, n, tone]) => (
          <div key={label as string} className="card p-4">
            <p className="text-xs text-ink-400">{label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{n}</p>
          </div>
        ))}
      </div>

      <Section title="Messages">
        <div className="mb-4 flex flex-wrap gap-2">
          {filter('All', { status: undefined }, !status)}
          {STATUSES.map((s) => filter(s[0].toUpperCase() + s.slice(1), { status: s }, status === s))}
          <span className="mx-1 w-px bg-ink-700" aria-hidden />
          {filter('Any channel', { channel: undefined }, !channel)}
          {filter('Email', { channel: 'email' }, channel === 'email')}
          {filter('Telegram', { channel: 'telegram' }, channel === 'telegram')}
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="Nothing here yet"
            description="Messages appear as orders come in: new-order alerts to you, delivery and receipt emails to buyers, and Telegram alerts."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-ink-400">
                <tr>
                  <th className="pb-2 font-medium">Message</th>
                  <th className="pb-2 font-medium">To</th>
                  <th className="pb-2 font-medium">Status</th>
                  <th className="pb-2 font-medium">Attempts</th>
                  <th className="pb-2 font-medium">Created</th>
                  <th className="pb-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-700/60">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="max-w-[300px] py-2.5 pr-3">
                      <p className="text-white">{EVENT_NAMES[r.event] ?? r.event}</p>
                      <p className="truncate text-xs text-ink-400" title={r.subject}>
                        {r.subject}
                      </p>
                      {r.lastError && r.status !== 'sent' ? (
                        <p className="mt-1 break-words text-xs text-red-300">{r.lastError}</p>
                      ) : null}
                    </td>
                    <td className="max-w-[200px] py-2.5 pr-3 text-xs text-ink-300">
                      <span className="mr-1 rounded bg-ink-700/70 px-1.5 py-0.5 text-[10px] uppercase text-ink-200">
                        {r.channel}
                      </span>
                      <span className="break-all font-mono">{r.recipient}</span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <DeliveryStatus status={r.status} />
                      {r.status === 'retrying' && r.nextAttemptAt ? (
                        <p className="mt-1 text-[11px] text-ink-400">next {when(r.nextAttemptAt)}</p>
                      ) : null}
                      {r.status === 'sent' ? <p className="mt-1 text-[11px] text-ink-400">{when(r.sentAt)}</p> : null}
                    </td>
                    <td className="py-2.5 pr-3 text-xs tabular-nums text-ink-300">
                      {r.attempts}/{NOTIFY_MAX_ATTEMPTS}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-ink-400">{when(r.createdAt)}</td>
                    <td className="py-2.5 text-right">
                      {canRetry && r.status !== 'sent' && r.payloadEnc ? (
                        <ActionForm action={retryNotificationAction} className="">
                          <input type="hidden" name="id" value={r.id} />
                          <SubmitButton variant="ghost">Retry now</SubmitButton>
                        </ActionForm>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 ? (
          <div className="mt-4 flex items-center justify-between text-xs text-ink-300">
            <span>
              Page {page} of {pages} · {total} messages
            </span>
            <span className="flex gap-2">
              {page > 1 ? (
                <Link href={qs({ page: String(page - 1) })} className="btn-ghost !px-2.5 !py-1.5 !text-xs">
                  Newer
                </Link>
              ) : null}
              {page < pages ? (
                <Link href={qs({ page: String(page + 1) })} className="btn-ghost !px-2.5 !py-1.5 !text-xs">
                  Older
                </Link>
              ) : null}
            </span>
          </div>
        ) : null}

        <p className="mt-4 text-xs text-ink-400">
          Kept for 90 days. A message that was not sent is kept for a week so you can retry it, then its content is
          deleted.
        </p>
      </Section>
    </>
  );
}
