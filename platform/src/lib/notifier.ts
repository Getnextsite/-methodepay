import 'server-only';
import { orderedName } from './items';
import { cleanHtml } from './html';
import type { Order, Product } from '@prisma/client';
import { decryptSecret } from './crypto';
import { env } from './env';
import { storeOrigin } from './domains/origin';
import { formatMoney } from './money';
import { orderBumpOf } from './offers';
import type { MerchantContext } from './gateway/types';
import { deliverEmail, deliverTelegram, type Track } from './notifications/outbox';
import { timeBucket } from './notifications/schedule';
import { approvalButtonsFor } from './notifications/telegram-buttons';
import {
  emailAvailable,
  transmitEmail,
  transmitTelegram,
  type EmailMessage,
  type TelegramMarkup,
} from './notifications/transport';

/**
 * Buyer and merchant notifications.
 *
 * Every function here returns a boolean and swallows transport errors. A dead
 * SMTP host or a revoked Telegram token must not roll back a payment that has
 * already settled — the order is the record of truth, the email is a courtesy.
 * Store notifications go through the outbox (notifications/outbox.ts): each is
 * logged for the merchant, retried if it fails, and sent at most once.
 */

type SendArgs = EmailMessage & {
  /** Log it, retry it if it fails, and never send it twice. Leave out for one-off sends (tests, sign-in links). */
  track?: Track;
};

/**
 * True when the email went out, or is queued for a retry; false when it
 * cannot be sent at all (no SMTP, no address, refused for good).
 */
export async function sendEmail(args: SendArgs): Promise<boolean> {
  if (!args.to || !emailAvailable()) return false;
  const { track, ...msg } = args;
  if (track) return (await deliverEmail(track, msg)).accepted;
  const outcome = await transmitEmail(msg);
  if (!outcome.ok) console.error('[notifier] email failed', { to: args.to, subject: args.subject, error: outcome.error });
  return outcome.ok;
}

export async function sendTelegram(
  ctx: MerchantContext,
  text: string,
  opts: { track?: Track; markup?: TelegramMarkup } = {},
): Promise<boolean> {
  const token = decryptSecret(ctx.notifications.telegramBotTokenEnc);
  const chatId = ctx.notifications.telegramChatId;
  if (!token || !chatId) return false;
  if (opts.track) return (await deliverTelegram(opts.track, chatId, { text, markup: opts.markup })).accepted;
  const outcome = await transmitTelegram(token, chatId, { text, markup: opts.markup });
  if (!outcome.ok) console.error('[notifier] telegram failed', outcome.error);
  return outcome.ok;
}

// ------------------------------------------------------------------ templates

function shell(body: string, accent = '#00ffa3'): string {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#0a0e1a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#e8ecf7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#10131c;border:1px solid #222738;border-radius:16px;overflow:hidden">
<tr><td style="height:3px;background:${accent}"></td></tr>
<tr><td style="padding:28px">${body}</td></tr>
</table>
<p style="color:#6b7391;font-size:12px;margin:16px 0 0">Sent by MethodePay</p>
</td></tr></table></body></html>`;
}

function row(label: string, value: string): string {
  return `<tr><td style="padding:6px 0;color:#9aa2bd;font-size:13px">${escapeHtml(label)}</td>
<td style="padding:6px 0;text-align:right;font-size:13px;color:#e8ecf7"><strong>${escapeHtml(value)}</strong></td></tr>`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function orderTable(order: Order, product: Product): string {
  return `<table role="presentation" width="100%" style="border-top:1px solid #222738;margin-top:16px">
${row('Reference', order.ref)}
${row('Product', orderedName(order, product.name))}
${row('Amount', formatMoney(order.amountCents, order.currency))}
${bumpRow(order)}
${order.paymentMethod ? row('Method', prettyMethod(order.paymentMethod)) : ''}
</table>`;
}

function bumpRow(order: Order): string {
  const bump = orderBumpOf(order.meta);
  return bump ? row('Order bump', `${bump.title} (+${formatMoney(bump.amountCents, order.currency)})`) : '';
}

export function prettyMethod(key: string): string {
  if (key.startsWith('manual_')) return `Manual method ${key.slice(7)}`;
  return key
    .replace(/^op_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// ------------------------------------------------------------------ messages

export async function notifyMerchantNewOrder(
  ctx: MerchantContext,
  order: Order,
  product: Product,
  opts: { claimed?: boolean } = {},
): Promise<boolean> {
  const wantsIt = opts.claimed
    ? ctx.notifications.notifyOnConfirm
    : ctx.notifications.notifyOnNewOrder;
  if (!wantsIt) return false;

  const headline = opts.claimed
    ? `Payment reported on ${order.ref}`
    : `New order ${order.ref}`;

  const recipients = [
    ...ctx.notifications.notifyEmails,
    ctx.notifications.supportEmail,
  ].filter(Boolean);

  const body = `<h2 style="margin:0 0 6px;font-size:18px">${escapeHtml(headline)}</h2>
<p style="margin:0;color:#9aa2bd;font-size:14px">${escapeHtml(order.buyerName)} &lt;${escapeHtml(order.buyerEmail)}&gt;${
    order.buyerCountry ? ` · ${escapeHtml(order.buyerCountry)}` : ''
  }</p>
${orderTable(order, product)}
${
  opts.claimed && order.paymentReference
    ? `<p style="margin:16px 0 0;font-size:14px">Buyer reference: <code style="background:#171b28;padding:2px 6px;border-radius:4px">${escapeHtml(order.paymentReference)}</code></p>`
    : ''
}
<p style="margin:20px 0 0"><a href="${env.appUrl}/dashboard/orders/${order.id}" style="background:#00ffa3;color:#06240f;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px">Open the order</a></p>`;

  // A payment can be reported again later (the buyer sends more details), so
  // that alert repeats; a double click within a few minutes does not.
  const track: Track = opts.claimed
    ? { accountId: ctx.account.id, event: 'order.payment_reported', key: `order.claimed:${order.id}:${timeBucket(10 * 60_000)}` }
    : { accountId: ctx.account.id, event: 'order.new', key: `order.new:${order.id}` };

  const emailed = await Promise.all(
    [...new Set(recipients)].map((to) =>
      sendEmail({ to, subject: headline, html: shell(body), replyTo: order.buyerEmail, track }),
    ),
  );

  const markup = opts.claimed ? await approvalButtonsFor(ctx.account.id, order.id).catch(() => undefined) : undefined;
  const telegram = await sendTelegram(
    ctx,
    [
      opts.claimed ? `<b>Payment reported</b>` : `<b>New order</b>`,
      `Ref: <code>${escapeHtml(order.ref)}</code>`,
      `Product: ${escapeHtml(orderedName(order, product.name))}`,
      `Amount: ${escapeHtml(formatMoney(order.amountCents, order.currency))}`,
      ...(orderBumpOf(order.meta)
        ? [`Order bump: ${escapeHtml(orderBumpOf(order.meta)!.title)} (+${escapeHtml(formatMoney(orderBumpOf(order.meta)!.amountCents, order.currency))})`]
        : []),
      `Buyer: ${escapeHtml(order.buyerName)} (${escapeHtml(order.buyerEmail)})`,
      order.paymentMethod ? `Method: ${escapeHtml(prettyMethod(order.paymentMethod))}` : '',
      order.paymentReference ? `Reference: <code>${escapeHtml(order.paymentReference)}</code>` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    { track, markup },
  );

  return emailed.some(Boolean) || telegram;
}

/**
 * Deliver the goods. Digital products carry a file link and/or an access code;
 * the code is decrypted here and nowhere else in the buyer-facing path.
 */
export async function notifyBuyerDelivery(
  ctx: MerchantContext,
  order: Order,
  product: Product,
): Promise<boolean> {
  const accessCode = decryptSecret(product.deliveryAccessCodeEnc);
  const storeName = ctx.notifications.storeName || ctx.account.name;

  const parts: string[] = [
    `<h2 style="margin:0 0 6px;font-size:18px">Your order is ready</h2>`,
    `<p style="margin:0;color:#9aa2bd;font-size:14px">Thanks, ${escapeHtml(order.buyerName)} — payment on ${escapeHtml(order.ref)} is confirmed.</p>`,
    orderTable(order, product),
  ];

  if (product.thanksMessage) {
    parts.push(`<div style="margin:16px 0 0;font-size:14px;line-height:1.6">${cleanHtml(product.thanksMessage)}</div>`);
  }
  if (product.deliveryFileUrl) {
    parts.push(
      `<p style="margin:20px 0 0"><a href="${escapeHtml(product.deliveryFileUrl)}" style="background:#00ffa3;color:#06240f;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px">Download your purchase</a></p>`,
    );
  }
  if (accessCode) {
    parts.push(
      `<p style="margin:20px 0 6px;color:#9aa2bd;font-size:13px">Your access details</p>
<pre style="background:#07080f;border:1px solid #222738;border-radius:10px;padding:14px;font-size:13px;color:#00ffa3;white-space:pre-wrap;margin:0">${escapeHtml(accessCode)}</pre>`,
    );
  }
  const { origin } = await storeOrigin(ctx.account.id);
  parts.push(
    `<p style="margin:18px 0 0;font-size:13px"><a href="${origin}/o/${order.nonce}/invoice" style="color:${ctx.profile.colorPrimary}">Download your receipt</a> · <a href="${origin}/my/${ctx.account.slug}" style="color:${ctx.profile.colorPrimary}">All your orders</a></p>`,
  );
  if (product.durationDays > 0 && order.serviceExpiresAt) {
    parts.push(
      `<p style="margin:16px 0 0;color:#9aa2bd;font-size:13px">Active until ${order.serviceExpiresAt.toISOString().slice(0, 10)}.</p>`,
    );
  }

  return sendEmail({
    to: order.buyerEmail,
    subject: `${storeName}: your order ${order.ref} is ready`,
    html: shell(parts.join('\n'), ctx.profile.colorPrimary),
    replyTo: ctx.notifications.supportEmail || undefined,
    fromName: storeName,
    track: { accountId: ctx.account.id, event: 'order.delivery', key: `order.delivery:${order.id}` },
  });
}

/** Sent when the buyer picks a manual rail, so they have the reference in writing. */
export async function notifyBuyerInstructions(
  ctx: MerchantContext,
  order: Order,
  product: Product,
  instructionsHtml: string,
): Promise<boolean> {
  const storeName = ctx.notifications.storeName || ctx.account.name;
  const body = `<h2 style="margin:0 0 6px;font-size:18px">Finish your payment</h2>
<p style="margin:0;color:#9aa2bd;font-size:14px">Order ${escapeHtml(order.ref)} is reserved. Here is how to complete it.</p>
${orderTable(order, product)}
<div style="margin:16px 0 0;font-size:14px;line-height:1.6">${cleanHtml(instructionsHtml)}</div>
<p style="margin:20px 0 0"><a href="${(await storeOrigin(ctx.account.id)).origin}/pay/${order.nonce}" style="background:${ctx.profile.colorPrimary};color:#06240f;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px">Open your payment page</a></p>`;

  return sendEmail({
    to: order.buyerEmail,
    subject: `${storeName}: how to pay for ${order.ref}`,
    html: shell(body, ctx.profile.colorPrimary),
    replyTo: ctx.notifications.supportEmail || undefined,
    fromName: storeName,
    track: { accountId: ctx.account.id, event: 'order.instructions', key: `order.instructions:${order.id}` },
  });
}

export async function notifyBuyerRefund(
  ctx: MerchantContext,
  order: Order,
  product: Product,
  reason: string,
): Promise<boolean> {
  const storeName = ctx.notifications.storeName || ctx.account.name;
  const body = `<h2 style="margin:0 0 6px;font-size:18px">Your order was refunded</h2>
<p style="margin:0;color:#9aa2bd;font-size:14px">Order ${escapeHtml(order.ref)} has been refunded in full.</p>
${orderTable(order, product)}
${reason ? `<p style="margin:16px 0 0;font-size:14px">${escapeHtml(reason)}</p>` : ''}
<p style="margin:16px 0 0;color:#9aa2bd;font-size:13px">Depending on your bank or wallet, the funds can take a few business days to appear.</p>`;

  return sendEmail({
    to: order.buyerEmail,
    subject: `${storeName}: refund for ${order.ref}`,
    html: shell(body, ctx.profile.colorPrimary),
    replyTo: ctx.notifications.supportEmail || undefined,
    fromName: storeName,
    track: { accountId: ctx.account.id, event: 'order.refund', key: `order.refund:${order.id}` },
  });
}

export async function notifyBuyerShipped(
  ctx: MerchantContext,
  order: Order,
  product: Product,
  tracking: { carrier: string | null; number: string | null; url: string | null },
): Promise<boolean> {
  const storeName = ctx.notifications.storeName || ctx.account.name;
  const body = `<h2 style="margin:0 0 6px;font-size:18px">Your order is on its way</h2>
<p style="margin:0;color:#9aa2bd;font-size:14px">Order ${escapeHtml(order.ref)} has shipped.</p>
${orderTable(order, product)}
${
  tracking.number
    ? `<p style="margin:16px 0 0;font-size:14px">Tracking: <strong>${escapeHtml(tracking.number)}</strong>${
        tracking.url
          ? ` — <a href="${escapeHtml(tracking.url)}" style="color:${ctx.profile.colorPrimary}">track it</a>`
          : ''
      }</p>`
    : ''
}`;

  return sendEmail({
    to: order.buyerEmail,
    subject: `${storeName}: ${order.ref} has shipped`,
    html: shell(body, ctx.profile.colorPrimary),
    fromName: storeName,
    // A corrected tracking number is a new message; the same one twice is not.
    track: {
      accountId: ctx.account.id,
      event: 'order.shipped',
      key: `order.shipped:${order.id}:${tracking.carrier ?? ''}:${tracking.number ?? ''}`,
    },
  });
}

export async function notifyRenewalReminder(
  ctx: MerchantContext,
  order: Order,
  product: Product,
  daysLeft: number,
  renewUrl: string,
): Promise<boolean> {
  const storeName = ctx.notifications.storeName || ctx.account.name;
  const expired = daysLeft <= 0;
  const subject = (expired
    ? ctx.notifications.renewExpiredSubject
    : ctx.notifications.renewSubject
  )
    .split('{product}')
    .join(product.name)
    .split('{days}')
    .join(String(daysLeft));

  const body = `<h2 style="margin:0 0 6px;font-size:18px">${escapeHtml(subject)}</h2>
<p style="margin:0;color:#9aa2bd;font-size:14px">${
    expired
      ? `Your access to ${escapeHtml(product.name)} has ended.`
      : `Your access to ${escapeHtml(product.name)} ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`
  }</p>
${
  ctx.notifications.renewDiscountCode
    ? `<p style="margin:16px 0 0;font-size:14px">Use code <code style="background:#171b28;padding:2px 6px;border-radius:4px">${escapeHtml(ctx.notifications.renewDiscountCode)}</code> when you renew.</p>`
    : ''
}
<p style="margin:20px 0 0"><a href="${escapeHtml(renewUrl)}" style="background:${ctx.profile.colorPrimary};color:#06240f;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px">Renew now</a></p>`;

  return sendEmail({
    to: order.buyerEmail,
    subject,
    html: shell(body, ctx.profile.colorPrimary),
    replyTo: ctx.notifications.supportEmail || undefined,
    fromName: storeName,
    track: { accountId: ctx.account.id, event: 'subscription.reminder', key: `renewal:${order.id}:${daysLeft}` },
  });
}

/** The 6-digit code that proves a buyer owns their email. Never logged or retried: it expires. */
export async function notifyBuyerCode(ctx: MerchantContext, to: string, code: string, minutes: number): Promise<boolean> {
  const storeName = ctx.notifications.storeName || ctx.account.name;
  const body = `<h2 style="margin:0 0 6px;font-size:18px">Confirm your email</h2>
<p style="margin:0;color:#9aa2bd;font-size:14px">Enter this code at ${escapeHtml(storeName)} to continue to payment.</p>
<p style="margin:20px 0;font-size:32px;font-weight:700;letter-spacing:8px">${code}</p>
<p style="margin:0;color:#9aa2bd;font-size:13px">It works for ${minutes} minutes. If you did not start this order, ignore this email and share the code with no one.</p>`;
  return sendEmail({
    to,
    subject: `${code} is your ${storeName} code`,
    html: shell(body, ctx.profile.colorPrimary),
    replyTo: ctx.notifications.supportEmail || undefined,
    fromName: storeName,
  });
}

/**
 * A plain operational alert to the merchant (a provider went down, an
 * endpoint was paused). Same recipients as new-order mail, plus Telegram.
 */
export async function notifyMerchantAlert(
  ctx: MerchantContext,
  subject: string,
  lines: string[],
  link?: { href: string; label: string },
  /** Told as well as the store's usual addresses, which an admin can change. */
  also: string[] = [],
): Promise<boolean> {
  const recipients = [...new Set([...ctx.notifications.notifyEmails, ctx.notifications.supportEmail, ...also].filter(Boolean))];
  const body = `<h2 style="margin:0 0 10px;font-size:18px">${escapeHtml(subject)}</h2>
${lines.map((l) => `<p style="margin:0 0 8px;color:#c7cde0;font-size:14px;line-height:1.6">${escapeHtml(l)}</p>`).join('\n')}
${
  link
    ? `<p style="margin:18px 0 0"><a href="${link.href}" style="background:#00ffa3;color:#06240f;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px">${escapeHtml(link.label)}</a></p>`
    : ''
}`;
  // The same alert at most once an hour.
  const track: Track = { accountId: ctx.account.id, event: 'store.alert', key: `alert:${subject}:${timeBucket(3_600_000)}` };
  const emailed = await Promise.all(recipients.map((to) => sendEmail({ to, subject, html: shell(body), track })));
  const telegram = await sendTelegram(ctx, [`<b>${escapeHtml(subject)}</b>`, ...lines.map(escapeHtml)].join('\n'), { track });
  return emailed.some(Boolean) || telegram;
}
