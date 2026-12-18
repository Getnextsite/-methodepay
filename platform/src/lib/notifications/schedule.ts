import { createHash } from 'node:crypto';

/**
 * Retry rules for merchant and buyer notifications. Pure, so they can be
 * tested and shown in the dashboard without the database.
 *
 * Shorter than the webhook schedule: an email about a sale is only useful
 * for a few hours, and after that the merchant sees it in the dashboard.
 */

/** Delay before attempt n+1, indexed by the number of attempts already made. */
export const NOTIFY_RETRY_DELAYS_MS = [
  60_000, // 1 min
  5 * 60_000, // 5 min
  30 * 60_000, // 30 min
  2 * 3_600_000, // 2 h
  8 * 3_600_000, // 8 h
] as const;

export const NOTIFY_MAX_ATTEMPTS = NOTIFY_RETRY_DELAYS_MS.length + 1;

/** How long a send may run before another worker may pick the row up again. */
export const SEND_LEASE_MS = 10 * 60_000;

export type NotifyStatus = 'pending' | 'sent' | 'retrying' | 'failed';

/** What a transport reports back. `permanent` means retrying cannot help. */
export type SendOutcome = { ok: true } | { ok: false; permanent: boolean; error: string; retryAfterMs?: number };

/**
 * State after an attempt. `attempts` counts the attempt that just finished.
 * A provider's retry-after (Telegram's 429) wins when it is longer than ours.
 */
export function afterSend(
  attempts: number,
  outcome: SendOutcome,
  now = Date.now(),
): { status: NotifyStatus; nextAttemptAt: Date | null } {
  if (outcome.ok) return { status: 'sent', nextAttemptAt: null };
  if (outcome.permanent || attempts >= NOTIFY_MAX_ATTEMPTS) return { status: 'failed', nextAttemptAt: null };
  const ours = NOTIFY_RETRY_DELAYS_MS[Math.min(attempts - 1, NOTIFY_RETRY_DELAYS_MS.length - 1)];
  const delay = Math.max(ours, Math.min(outcome.retryAfterMs ?? 0, 3_600_000));
  return { status: 'retrying', nextAttemptAt: new Date(now + delay) };
}

/** Telegram: 429 and 5xx are temporary; any other 4xx (bad token, blocked bot, wrong chat) is not. */
export function telegramOutcome(status: number, description: string, retryAfterSec?: number): SendOutcome {
  if (status >= 200 && status < 300) return { ok: true };
  const temporary = status === 429 || status >= 500 || status === 0;
  return {
    ok: false,
    permanent: !temporary,
    error: `Telegram ${status || 'network error'}: ${description}`.slice(0, 500),
    retryAfterMs: retryAfterSec ? retryAfterSec * 1000 : undefined,
  };
}

/** SMTP: a 5xx reply is a refusal (bad address, rejected sender); anything else may pass later. */
export function smtpOutcome(responseCode: number | undefined, message: string): SendOutcome {
  const permanent = typeof responseCode === 'number' && responseCode >= 500 && responseCode < 600;
  return { ok: false, permanent, error: `${responseCode ? `SMTP ${responseCode}: ` : ''}${message}`.slice(0, 500) };
}

/** Bucket a time so "the same event" means "within this window", for events that may legitimately repeat. */
export function timeBucket(windowMs: number, now = Date.now()): string {
  return String(Math.floor(now / windowMs));
}

export function dedupeHash(key: string, channel: string, recipient: string): string {
  return createHash('sha256').update(`${key}\u0000${channel}\u0000${recipient.toLowerCase()}`).digest('hex');
}

