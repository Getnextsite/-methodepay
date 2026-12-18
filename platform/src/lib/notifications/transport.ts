import 'server-only';
import nodemailer from 'nodemailer';
import { emailConfigured, env } from '../env';
import { smtpOutcome, telegramOutcome, type SendOutcome } from './schedule';

/** The bare senders. No logging, no retries: the outbox does that. */

let transport: nodemailer.Transporter | null = null;

function mailer(): nodemailer.Transporter | null {
  if (!emailConfigured()) return null;
  if (transport) return transport;
  const { host, port, user, pass, secure } = env.smtp;
  transport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
  });
  return transport;
}

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  fromName?: string;
};

function extractAddress(from: string): string {
  const match = from.match(/<([^>]+)>/);
  return match ? match[1] : from;
}

export function emailAvailable(): boolean {
  return emailConfigured();
}

export async function transmitEmail(msg: EmailMessage): Promise<SendOutcome> {
  const tx = mailer();
  if (!tx) return { ok: false, permanent: true, error: 'Email is not set up on this server (SMTP).' };
  if (!msg.to) return { ok: false, permanent: true, error: 'No recipient.' };
  try {
    await tx.sendMail({
      from: msg.fromName ? `${msg.fromName.replace(/[<>"]/g, '')} <${extractAddress(env.smtp.from)}>` : env.smtp.from,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      replyTo: msg.replyTo,
    });
    return { ok: true };
  } catch (error) {
    const e = error as { responseCode?: number; message?: string };
    return smtpOutcome(e.responseCode, e.message ?? String(error));
  }
}

export type TelegramMarkup = { inline_keyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> };

export type TelegramMessage = { text: string; markup?: TelegramMarkup; replyTo?: number };

/** Calls one Bot API method. Never throws. */
export async function telegramCall(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ status: number; ok: boolean; description: string; result?: unknown; retryAfter?: number }> {
  try {
    // TELEGRAM_API_URL is only for tests against a fake Bot API.
    const base = (process.env.TELEGRAM_API_URL || 'https://api.telegram.org').replace(/\/$/, '');
    const res = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: unknown;
      parameters?: { retry_after?: number };
    };
    return {
      status: res.status,
      ok: res.ok && json.ok !== false,
      description: json.description ?? res.statusText,
      result: json.result,
      retryAfter: json.parameters?.retry_after,
    };
  } catch (error) {
    return { status: 0, ok: false, description: error instanceof Error ? error.message : String(error) };
  }
}

export async function transmitTelegram(token: string, chatId: string, msg: TelegramMessage): Promise<SendOutcome> {
  if (!token || !chatId) return { ok: false, permanent: true, error: 'Telegram is not set up for this store.' };
  const r = await telegramCall(token, 'sendMessage', {
    chat_id: chatId,
    text: msg.text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(msg.markup ? { reply_markup: msg.markup } : {}),
    ...(msg.replyTo ? { reply_parameters: { message_id: msg.replyTo, allow_sending_without_reply: true } } : {}),
  });
  return telegramOutcome(r.ok ? 200 : r.status || 0, r.description, r.retryAfter);
}
