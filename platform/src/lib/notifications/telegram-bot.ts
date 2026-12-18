import 'server-only';
import { prisma } from '../db';
import { decryptSecret } from '../crypto';
import { env } from '../env';
import { formatMoney } from '../money';
import { escapeHtml } from '../notifier';
import { approve, ConfirmationError, OPEN, reject } from '../confirmation/service';
import { telegramCall, type TelegramMarkup } from './transport';
import { CALLBACK_RE, confirmButtons, decisionButtons, webhookSecret, webhookUrl } from './telegram-buttons';

/**
 * Approving payment evidence from Telegram.
 *
 * A tap only counts when all of these hold, checked on every tap:
 * - the call carries this store's webhook secret (checked by the route);
 * - the store has Telegram approvals turned on;
 * - it comes from the store's configured chat, and that chat is a private
 *   chat with the very person tapping (so a group member cannot approve);
 * - the confirmation belongs to this store and is still open.
 * Approve and Reject each need a second, confirming tap.
 */

export const TELEGRAM_REJECT_REASON =
  'The seller could not find this payment on their side. If you did pay, reply to this email with your proof of payment.';

type CallbackQuery = {
  id: string;
  data?: string;
  from: { id: number; username?: string; first_name?: string };
  message?: { message_id: number; chat: { id: number; type: string } };
};

export async function handleTelegramUpdate(accountId: string, update: { callback_query?: CallbackQuery }): Promise<void> {
  const cq = update.callback_query;
  if (!cq || typeof cq.id !== 'string' || !cq.from) return;

  const settings = await prisma.notificationSettings.findUnique({ where: { accountId } });
  const token = decryptSecret(settings?.telegramBotTokenEnc);
  if (!settings || !token) return;

  const answer = (text: string, alert = false) =>
    telegramCall(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: text.slice(0, 190), show_alert: alert });

  const chat = cq.message?.chat;
  const messageId = cq.message?.message_id;
  if (!settings.telegramApprovals) {
    await answer('Telegram approvals are off for this store. Decide in the dashboard.', true);
    return;
  }
  const chatId = String(chat?.id ?? '');
  if (!chat || chat.type !== 'private' || chatId !== settings.telegramChatId || String(cq.from.id) !== chatId) {
    await answer("Only the store's own private chat with this bot can decide payments.", true);
    return;
  }

  const setButtons = (markup?: TelegramMarkup) =>
    telegramCall(token, 'editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: markup ?? { inline_keyboard: [] },
    });

  const match = CALLBACK_RE.exec(cq.data ?? '');
  if (!match) {
    await answer('That button is not recognised.');
    return;
  }
  const [, verb, id] = match;

  const c = await prisma.paymentConfirmation.findFirst({
    where: { id, accountId },
    include: { order: true },
  });
  if (!c) {
    await setButtons();
    await answer('That payment no longer exists.', true);
    return;
  }
  if (!OPEN.includes(c.status)) {
    await setButtons();
    await answer(`Already decided: ${c.status.toLowerCase().replace(/_/g, ' ')}.`, true);
    return;
  }

  const ref = c.order.ref;
  const amount = formatMoney(c.order.amountCents, c.order.currency);
  const who = cq.from.username ? `@${cq.from.username}` : `user ${cq.from.id}`;
  const actor = `telegram:${who}`.slice(0, 80);
  const say = (html: string) =>
    telegramCall(token, 'sendMessage', {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      ...(messageId ? { reply_parameters: { message_id: messageId, allow_sending_without_reply: true } } : {}),
    });

  try {
    switch (verb) {
      case 'a':
        await setButtons(confirmButtons('approve', id));
        await answer(`Mark ${ref} (${amount}) as paid and deliver it? Only if you can see the money.`, true);
        return;
      case 'r':
        await setButtons(confirmButtons('reject', id));
        await answer(`Reject the payment for ${ref}? The order is cancelled and the buyer is told.`, true);
        return;
      case 'b':
        await setButtons(decisionButtons(id));
        await answer('');
        return;
      case 'A':
        await approve(id, accountId, actor, 'Approved from Telegram.');
        await setButtons();
        await answer('Approved. The order is paid.');
        await say(`✅ <b>Approved</b> by ${escapeHtml(who)}. <code>${escapeHtml(ref)}</code> (${escapeHtml(amount)}) is paid and the buyer gets their order.`);
        return;
      case 'R':
        await reject(id, accountId, actor, TELEGRAM_REJECT_REASON);
        await setButtons();
        await answer('Rejected. The buyer has been told.');
        await say(`❌ <b>Rejected</b> by ${escapeHtml(who)}. <code>${escapeHtml(ref)}</code> is cancelled and the buyer was emailed.`);
        return;
    }
  } catch (error) {
    if (error instanceof ConfirmationError) {
      await answer(error.message, true);
      return;
    }
    throw error;
  }
}

// ---------------------------------------------------------------- set up

export type ConnectResult = { ok: true } | { ok: false; error: string };

/** Points the store's bot at our webhook, then turns approvals on. */
export async function connectTelegramApprovals(accountId: string): Promise<ConnectResult> {
  const settings = await prisma.notificationSettings.findUnique({ where: { accountId } });
  const token = decryptSecret(settings?.telegramBotTokenEnc);
  if (!settings || !token || !settings.telegramChatId) {
    return { ok: false, error: 'Save a bot token and chat ID first.' };
  }
  if (!/^\d+$/.test(settings.telegramChatId)) {
    return {
      ok: false,
      error: 'Approvals need your own private chat with the bot (a positive chat ID), not a group or channel.',
    };
  }
  if (!env.appUrl.startsWith('https://')) {
    return { ok: false, error: 'Telegram can only reach a public https address, and this server has none (APP_URL).' };
  }
  const r = await telegramCall(token, 'setWebhook', {
    url: webhookUrl(accountId),
    secret_token: webhookSecret(accountId),
    allowed_updates: ['callback_query'],
    drop_pending_updates: true,
  });
  if (!r.ok) return { ok: false, error: `Telegram refused: ${r.description}` };
  await prisma.notificationSettings.update({ where: { accountId }, data: { telegramApprovals: true } });
  return { ok: true };
}

export async function disconnectTelegramApprovals(accountId: string): Promise<void> {
  const settings = await prisma.notificationSettings.findUnique({ where: { accountId } });
  const token = decryptSecret(settings?.telegramBotTokenEnc);
  if (token) await telegramCall(token, 'deleteWebhook', {});
  await prisma.notificationSettings.update({ where: { accountId }, data: { telegramApprovals: false } });
}
