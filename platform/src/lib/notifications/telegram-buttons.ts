import 'server-only';
import { createHmac } from 'node:crypto';
import { prisma } from '../db';
import { env } from '../env';
import type { TelegramMarkup } from './transport';

/**
 * Inline buttons for approving payment evidence from Telegram, and the secret
 * that proves a webhook call really comes from Telegram for this store.
 *
 * Callback data is `<verb>:<confirmationId>`:
 *   a / r  first tap on Approve / Reject (asks to confirm)
 *   A / R  the confirming tap (acts)
 *   b      back to the first pair
 * Nothing in it is trusted: the handler re-checks the store, the chat, the
 * person and the confirmation's status on every tap.
 */

export const CALLBACK_RE = /^([arARb]):([a-z0-9]{20,40})$/;

/** Telegram only accepts [A-Za-z0-9_-], up to 256 characters. Hex fits. */
export function webhookSecret(accountId: string): string {
  return createHmac('sha256', env.sessionSecret).update(`telegram-webhook:${accountId}`).digest('hex');
}

export function webhookUrl(accountId: string): string {
  return `${env.appUrl}/api/telegram/${accountId}`;
}

export function reviewUrl(confirmationId: string): string {
  return `${env.appUrl}/dashboard/confirmations/${confirmationId}`;
}

/** Telegram refuses URL buttons that point at localhost or plain http. */
function linkRow(confirmationId: string) {
  return env.appUrl.startsWith('https://') ? [[{ text: 'Open in dashboard', url: reviewUrl(confirmationId) }]] : [];
}

export function decisionButtons(confirmationId: string): TelegramMarkup {
  return {
    inline_keyboard: [
      [
        { text: '✅ Approve', callback_data: `a:${confirmationId}` },
        { text: '❌ Reject', callback_data: `r:${confirmationId}` },
      ],
      ...linkRow(confirmationId),
    ],
  };
}

export function confirmButtons(kind: 'approve' | 'reject', confirmationId: string): TelegramMarkup {
  return {
    inline_keyboard: [
      [
        kind === 'approve'
          ? { text: 'Yes, mark it paid', callback_data: `A:${confirmationId}` }
          : { text: 'Yes, reject it', callback_data: `R:${confirmationId}` },
        { text: 'Back', callback_data: `b:${confirmationId}` },
      ],
    ],
  };
}

/**
 * Buttons for the "payment reported" alert, when the store has Telegram
 * approvals on and the order has evidence waiting for a decision.
 */
export async function approvalButtonsFor(accountId: string, orderId: string): Promise<TelegramMarkup | undefined> {
  const settings = await prisma.notificationSettings.findUnique({
    where: { accountId },
    select: { telegramApprovals: true },
  });
  if (!settings?.telegramApprovals) return undefined;
  const c = await prisma.paymentConfirmation.findFirst({
    where: { orderId, accountId, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return c ? decisionButtons(c.id) : undefined;
}
