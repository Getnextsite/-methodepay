import 'server-only';
import { randomUUID } from 'node:crypto';
import { prisma } from '../db';
import { decryptSecret, encryptSecret } from '../crypto';
import { afterSend, dedupeHash, SEND_LEASE_MS, type SendOutcome } from './schedule';
import { transmitEmail, transmitTelegram, type EmailMessage, type TelegramMessage } from './transport';

/**
 * The notification outbox. Every tracked email or Telegram message is written
 * here first, then sent. That gives three things:
 *
 * - a log the merchant can read (what went out, to whom, and why not);
 * - retries for sends that fail for a temporary reason;
 * - no duplicates: one row per (store, event key, channel, recipient), so an
 *   event that fires twice sends once.
 *
 * The body is stored encrypted, and only until it is sent.
 */

export type Track = {
  accountId: string;
  /** Shown in the log: order.new, order.delivery, ... */
  event: string;
  /** What makes this send unique, e.g. `order.delivery:<orderId>`. */
  key: string;
};

type Payload = { kind: 'email'; msg: EmailMessage } | { kind: 'telegram'; msg: TelegramMessage };

/** True when the message went out or is queued to retry; false when it cannot be sent at all. */
export type DeliverResult = { accepted: boolean; status: 'sent' | 'retrying' | 'failed' | 'duplicate'; id?: string };

export async function deliverEmail(track: Track, msg: EmailMessage): Promise<DeliverResult> {
  if (!msg.to) return { accepted: false, status: 'failed' };
  return deliver(track, 'email', msg.to, msg.subject, { kind: 'email', msg });
}

export async function deliverTelegram(track: Track, chatId: string, msg: TelegramMessage): Promise<DeliverResult> {
  if (!chatId) return { accepted: false, status: 'failed' };
  const subject = msg.text.replace(/<[^>]+>/g, '').split('\n')[0].slice(0, 190);
  return deliver(track, 'telegram', chatId, subject, { kind: 'telegram', msg });
}

async function deliver(
  track: Track,
  channel: 'email' | 'telegram',
  recipient: string,
  subject: string,
  payload: Payload,
): Promise<DeliverResult> {
  const id = randomUUID().replace(/-/g, '');
  const dedupeKey = dedupeHash(track.key, channel, recipient);
  try {
    // ON CONFLICT DO NOTHING: a duplicate is expected, not an error.
    const { count } = await prisma.notificationDelivery.createMany({
      skipDuplicates: true,
      data: {
        id,
        accountId: track.accountId,
        channel,
        event: track.event.slice(0, 60),
        dedupeKey,
        recipient: recipient.slice(0, 190),
        subject: subject.slice(0, 190),
        payloadEnc: encryptSecret(JSON.stringify(payload)),
        status: 'pending',
        // A lease: if this process dies mid-send, the sweep picks it up later.
        nextAttemptAt: new Date(Date.now() + SEND_LEASE_MS),
      },
    });
    if (count === 0) {
      const existing = await prisma.notificationDelivery.findUnique({
        where: { accountId_dedupeKey: { accountId: track.accountId, dedupeKey } },
        select: { id: true, status: true },
      });
      return { accepted: existing?.status !== 'failed', status: 'duplicate', id: existing?.id };
    }
  } catch (error) {
    // The log is down: still try to send, untracked, rather than lose the message.
    console.error('[outbox] could not record a notification', error);
    const outcome = await transmit(track.accountId, channel, recipient, payload);
    return { accepted: outcome.ok, status: outcome.ok ? 'sent' : 'failed' };
  }

  const status = await attempt(id, 0, track.accountId, channel, recipient, payload);
  // Piggyback: a store that is sending anyway clears a little of its backlog.
  void retryDueNotifications({ accountId: track.accountId, limit: 3 }).catch(() => {});
  return { accepted: status !== 'failed', status, id: id };
}

async function transmit(accountId: string, channel: string, recipient: string, payload: Payload): Promise<SendOutcome> {
  if (payload.kind === 'email') return transmitEmail({ ...payload.msg, to: recipient });
  // The token is read at send time, so a retry after the merchant fixes a bad token works.
  const settings = await prisma.notificationSettings.findUnique({
    where: { accountId },
    select: { telegramBotTokenEnc: true },
  });
  return transmitTelegram(decryptSecret(settings?.telegramBotTokenEnc), recipient, payload.msg);
}

async function attempt(
  id: string,
  previousAttempts: number,
  accountId: string,
  channel: string,
  recipient: string,
  payload: Payload,
): Promise<'sent' | 'retrying' | 'failed'> {
  const outcome = await transmit(accountId, channel, recipient, payload);
  const attempts = previousAttempts + 1;
  const next = afterSend(attempts, outcome);
  await prisma.notificationDelivery.update({
    where: { id },
    data: {
      attempts,
      status: next.status,
      nextAttemptAt: next.nextAttemptAt,
      lastError: outcome.ok ? null : outcome.error,
      sentAt: outcome.ok ? new Date() : undefined,
      // Sent: the body is not needed any more. A failed one keeps it for a
      // manual retry, for a week at most (see pruneNotificationLog).
      payloadEnc: next.status === 'sent' ? null : undefined,
    },
  });
  if (!outcome.ok) console.warn(`[outbox] ${channel} ${next.status}: ${outcome.error}`);
  return next.status as 'sent' | 'retrying' | 'failed';
}

function readPayload(enc: string | null): Payload | null {
  if (!enc) return null;
  try {
    const p = JSON.parse(decryptSecret(enc)) as Payload;
    return p && (p.kind === 'email' || p.kind === 'telegram') ? p : null;
  } catch {
    return null;
  }
}

/** Claim one due row (so two workers never send it twice), then send it. */
async function claimAndSend(id: string): Promise<'sent' | 'retrying' | 'failed' | 'skipped'> {
  const now = new Date();
  const claimed = await prisma.notificationDelivery.updateMany({
    where: { id, status: { in: ['pending', 'retrying'] }, nextAttemptAt: { lte: now } },
    data: { nextAttemptAt: new Date(now.getTime() + SEND_LEASE_MS) },
  });
  if (!claimed.count) return 'skipped';
  const row = await prisma.notificationDelivery.findUnique({ where: { id } });
  if (!row) return 'skipped';
  const payload = readPayload(row.payloadEnc);
  if (!payload) {
    await prisma.notificationDelivery.update({
      where: { id },
      data: { status: 'failed', nextAttemptAt: null, payloadEnc: null, lastError: 'The message could not be read back for a retry.' },
    });
    return 'failed';
  }
  return attempt(row.id, row.attempts, row.accountId, row.channel, row.recipient, payload);
}

export async function retryDueNotifications(opts: { accountId?: string; limit?: number } = {}) {
  const due = await prisma.notificationDelivery.findMany({
    where: {
      status: { in: ['pending', 'retrying'] },
      nextAttemptAt: { lte: new Date() },
      ...(opts.accountId ? { accountId: opts.accountId } : {}),
    },
    orderBy: { nextAttemptAt: 'asc' },
    take: opts.limit ?? 100,
    select: { id: true },
  });
  const tally = { sent: 0, retrying: 0, failed: 0, skipped: 0 };
  for (const { id } of due) tally[await claimAndSend(id)] += 1;
  return tally;
}

/** "Retry now" from the dashboard: only for a row still holding its message. */
export async function retryNow(id: string, accountId: string): Promise<'sent' | 'retrying' | 'failed' | 'gone'> {
  const row = await prisma.notificationDelivery.findFirst({ where: { id, accountId } });
  if (!row || row.status === 'sent' || !row.payloadEnc) return 'gone';
  await prisma.notificationDelivery.update({ where: { id }, data: { status: 'retrying', nextAttemptAt: new Date() } });
  const result = await claimAndSend(id);
  return result === 'skipped' ? 'retrying' : result;
}

/**
 * Housekeeping: forget the body of anything not sent within a week (it may
 * hold an access code), and drop log entries older than 90 days.
 */
export async function pruneNotificationLog(): Promise<{ wiped: number; deleted: number }> {
  const week = new Date(Date.now() - 7 * 86_400_000);
  const wiped = await prisma.notificationDelivery.updateMany({
    where: { payloadEnc: { not: null }, createdAt: { lt: week } },
    data: { payloadEnc: null, status: 'failed', nextAttemptAt: null },
  });
  const deleted = await prisma.notificationDelivery.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - 90 * 86_400_000) } },
  });
  return { wiped: wiped.count, deleted: deleted.count };
}
