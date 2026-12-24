import 'server-only';
import type { ConfirmationStatus, Order, PaymentConfirmation, Prisma, Product } from '@prisma/client';
import { prisma } from '../db';
import { methodDefinition } from '../gateway/registry';
import { loadMerchantContext } from '../gateway/context';
import { claimPayment, markCancelled, markPaid } from '../orders';
import { escapeHtml, sendEmail } from '../notifier';
import { env } from '../env';
import { deleteObject, getObject, putObject, storageConfigured } from '../storage/r2';
import { storeOrigin } from '../domains/origin';
import { FILE_LIMITS, safeFileName, sniffType, storageKey } from './files';
import { createHash, randomUUID } from 'node:crypto';
import {
  asksForForm,
  defaultDefinition,
  definitionProblem,
  inputFields,
  withoutUpload,
  isComplete,
  newPaymentId,
  parseDefinition,
  validateSubmission,
  type Channel,
  type FieldValues,
  type ProfileDefinition,
} from './profile';

/**
 * The confirmation workflow. Every status change goes through here.
 *
 * Two rules hold throughout: a buyer's confirmation (a form, a channel click)
 * can only ever put a payment in front of the merchant, never mark it paid;
 * and the order becomes paid only through `markPaid`, called here solely when
 * a signed-in merchant approves.
 */

export const OPEN: ConfirmationStatus[] = ['AWAITING_SUBMISSION', 'SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED'];
const BUYER_CAN_SUBMIT: ConfirmationStatus[] = ['AWAITING_SUBMISSION', 'SUBMITTED', 'INFO_REQUESTED'];

export class ConfirmationError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
  }
}

/** Methods the merchant settles by hand. Automatic rails confirm themselves. */
export function needsConfirmation(methodKey: string | null): boolean {
  if (!methodKey) return false;
  if (methodKey.startsWith('manual_')) return true;
  return methodDefinition(methodKey)?.settlement === 'manual';
}

/** Give an order its Payment ID if it predates them. Retries on the rare clash. */
export async function ensurePaymentId(order: Pick<Order, 'id' | 'paymentId'>): Promise<string> {
  if (order.paymentId) return order.paymentId;
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = newPaymentId();
    const updated = await prisma.order
      .updateMany({ where: { id: order.id, paymentId: null }, data: { paymentId: candidate } })
      .catch(() => null); // unique clash: try another
    if (updated?.count) return candidate;
    const fresh = await prisma.order.findUnique({ where: { id: order.id }, select: { paymentId: true } });
    if (fresh?.paymentId) return fresh.paymentId;
  }
  throw new Error('Could not allocate a Payment ID.');
}

/** The rules a method uses now: the merchant's latest version, else the store defaults. */
export async function currentDefinition(
  accountId: string,
  methodKey: string,
): Promise<{ definition: ProfileDefinition; versionId: string | null; version: number }> {
  const profile = await prisma.confirmationProfile.findUnique({
    where: { accountId_methodKey: { accountId, methodKey } },
  });
  if (profile?.currentVersionId) {
    const v = await prisma.confirmationProfileVersion.findUnique({ where: { id: profile.currentVersionId } });
    if (v) return { definition: parseDefinition(v.definition), versionId: v.id, version: v.version };
  }
  const ctx = await loadMerchantContext(accountId);
  const manual = methodKey.startsWith('manual_')
    ? ctx.manualMethods.find((m) => m.slot === Number(methodKey.slice(7)))
    : null;
  return {
    definition: defaultDefinition({
      methodKey,
      storeChannels: ctx.notifications.confirmChannels,
      telegram: ctx.notifications.confirmTelegram,
      manualRequireReference: manual ? manual.requireReference : undefined,
    }),
    versionId: null,
    version: 0,
  };
}

/** Save a new version. Saving identical rules creates nothing. */
export async function saveProfile(
  accountId: string,
  methodKey: string,
  raw: unknown,
  actor: string,
): Promise<{ version: number; changed: boolean }> {
  const definition = parseDefinition(raw);
  const problem = definitionProblem(definition);
  if (problem) throw new ConfirmationError(problem);

  return prisma.$transaction(async (tx) => {
    const profile = await tx.confirmationProfile.upsert({
      where: { accountId_methodKey: { accountId, methodKey } },
      create: { accountId, methodKey },
      update: {},
    });
    const latest = await tx.confirmationProfileVersion.findFirst({
      where: { profileId: profile.id },
      orderBy: { version: 'desc' },
    });
    if (latest && JSON.stringify(parseDefinition(latest.definition)) === JSON.stringify(definition)) {
      return { version: latest.version, changed: false };
    }
    const version = (latest?.version ?? 0) + 1;
    const created = await tx.confirmationProfileVersion.create({
      data: { profileId: profile.id, version, definition: definition as unknown as Prisma.InputJsonObject, createdBy: actor },
    });
    await tx.confirmationProfile.update({ where: { id: profile.id }, data: { currentVersionId: created.id } });
    return { version, changed: true };
  }, { maxWait: 10_000, timeout: 20_000 });
}

/**
 * The confirmation for an order, created the first time the buyer reaches the
 * payment page, with the rules in force at that moment copied onto it.
 */
export async function confirmationFor(
  order: Pick<Order, 'id' | 'accountId' | 'paymentMethod' | 'paymentId' | 'status'>,
): Promise<PaymentConfirmation | null> {
  if (!needsConfirmation(order.paymentMethod)) return null;
  await ensurePaymentId(order);
  const existing = await prisma.paymentConfirmation.findUnique({ where: { orderId: order.id } });
  if (existing) return expireIfDue(existing);

  const { definition, versionId } = await currentDefinition(order.accountId, order.paymentMethod!);
  const status: ConfirmationStatus =
    order.status === 'PAID' ? 'APPROVED' : order.status === 'AWAITING_VERIFICATION' ? 'SUBMITTED' : 'AWAITING_SUBMISSION';
  try {
    return await prisma.paymentConfirmation.create({
      data: {
        accountId: order.accountId,
        orderId: order.id,
        profileVersionId: versionId,
        definition: definition as unknown as Prisma.InputJsonObject,
        status,
        expiresAt: definition.expiryHours ? new Date(Date.now() + definition.expiryHours * 3_600_000) : null,
      },
    });
  } catch {
    // Two tabs opening the page at once: the other one won.
    return prisma.paymentConfirmation.findUnique({ where: { orderId: order.id } });
  }
}

async function expireIfDue(c: PaymentConfirmation): Promise<PaymentConfirmation> {
  if (!c.expiresAt || c.expiresAt > new Date() || !['AWAITING_SUBMISSION', 'INFO_REQUESTED'].includes(c.status)) return c;
  await prisma.paymentConfirmation.updateMany({
    where: { id: c.id, status: c.status },
    data: { status: 'EXPIRED' },
  });
  await event(c.orderId, 'confirmation_expired', 'system', 'The time to confirm this payment ran out.');
  return { ...c, status: 'EXPIRED' };
}

/** Expire everything overdue for one store, before listing it. */
export async function expireOverdue(accountId: string): Promise<void> {
  const due = await prisma.paymentConfirmation.findMany({
    where: { accountId, status: { in: ['AWAITING_SUBMISSION', 'INFO_REQUESTED'] }, expiresAt: { lt: new Date() } },
    take: 200,
  });
  for (const c of due) await expireIfDue(c);
}

async function event(orderId: string, type: string, actor: string, note: string, meta: Prisma.InputJsonObject = {}) {
  await prisma.orderEvent.create({ data: { orderId, type, actor, note, meta } });
}

async function openOrderByNonce(nonce: string) {
  const order = await prisma.order.findUnique({ where: { nonce }, include: { product: true } });
  if (!order) throw new ConfirmationError('Order not found.', 404);
  if (['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(order.status)) throw new ConfirmationError('That order is closed.', 409);
  const confirmation = await confirmationFor(order);
  if (!confirmation) throw new ConfirmationError('This payment method confirms itself.', 409);
  return { order, confirmation };
}

const CHANNEL_NAMES: Record<Channel, string> = { whatsapp: 'WhatsApp', email: 'email', telegram: 'Telegram' };

/**
 * The buyer opened a channel link. Recorded as opened, never as sent: the
 * link cannot tell us whether a message followed.
 */
export async function recordChannel(nonce: string, channel: Channel): Promise<{ status: ConfirmationStatus }> {
  const { order, confirmation } = await openOrderByNonce(nonce);
  const def = rules(confirmation);
  if (def.channels[channel] === 'off') throw new ConfirmationError('That channel is not offered for this payment.');
  if (order.status === 'PAID') return { status: confirmation.status };

  const opened = Array.from(new Set([...confirmation.channelsOpened, channel]));
  if (opened.length !== confirmation.channelsOpened.length) {
    await prisma.paymentConfirmation.update({ where: { id: confirmation.id }, data: { channelsOpened: opened } });
    await event(order.id, 'channel_opened', 'buyer', `Buyer opened ${CHANNEL_NAMES[channel]}. That does not show a message was sent.`, { channel });
  }

  const formSubmitted = confirmation.submission > 0;
  // Answering a request for more by message counts as answering it.
  if (confirmation.status === 'INFO_REQUESTED') {
    return complete(order, confirmation, { channel, reference: undefined, submission: confirmation.submission, resubmitted: true });
  }
  if (confirmation.status === 'AWAITING_SUBMISSION' && isComplete(def, { formSubmitted, channelsOpened: opened })) {
    return complete(order, confirmation, { channel, reference: undefined, submission: confirmation.submission });
  }
  return { status: confirmation.status };
}

/** The buyer submitted the form. Idempotent on the key the page sends. */
export async function submitForm(
  nonce: string,
  raw: FieldValues,
  idempotencyKey: string,
  fileIds: string[] = [],
): Promise<{ status: ConfirmationStatus; duplicate?: boolean; orderId: string }> {
  const { order, confirmation } = await openOrderByNonce(nonce);
  if (idempotencyKey && confirmation.lastIdempotencyKey === idempotencyKey) {
    return { status: confirmation.status, duplicate: true, orderId: order.id };
  }
  if (order.status === 'PAID') return { status: confirmation.status, orderId: order.id };
  if (confirmation.status === 'EXPIRED') throw new ConfirmationError('The time to confirm this payment has run out. Contact the seller.', 410);
  if (!BUYER_CAN_SUBMIT.includes(confirmation.status)) {
    throw new ConfirmationError('The seller is already reviewing your payment.', 409);
  }

  const def = rules(confirmation);
  if (!asksForForm(def)) throw new ConfirmationError('This payment has nothing to fill in.');
  const checked = validateSubmission(def, raw);

  // Attached receipts: only files uploaded for this payment and not yet sent.
  const wanted = Array.from(new Set(fileIds.filter((id) => typeof id === 'string' && /^[a-z0-9]{20,40}$/.test(id))));
  const files =
    def.upload === 'off' || !wanted.length
      ? []
      : await prisma.paymentConfirmationFile.findMany({
          where: { id: { in: wanted }, confirmationId: confirmation.id, submission: 0 },
          select: { id: true, sha256: true },
        });
  const errors: Record<string, string> = checked.ok ? {} : { ...checked.errors };
  if (wanted.length > FILE_LIMITS.perSubmission) errors._upload = `Attach at most ${FILE_LIMITS.perSubmission} files.`;
  else if (def.upload === 'required' && !files.length) errors._upload = 'Attach a screenshot or receipt of your payment.';
  if (!checked.ok || Object.keys(errors).length) throw new ConfirmationError('Check the highlighted fields.', 422, errors);
  if (!checked.values.length && !files.length) {
    throw new ConfirmationError('Fill in at least one field or attach a receipt.', 422);
  }

  const submission = confirmation.submission + 1;
  // Claim the submission number first, so a double click cannot write twice.
  const claimed = await prisma.paymentConfirmation.updateMany({
    where: { id: confirmation.id, submission: confirmation.submission },
    data: { submission, lastIdempotencyKey: idempotencyKey || null },
  });
  if (!claimed.count) {
    const now = await prisma.paymentConfirmation.findUniqueOrThrow({ where: { id: confirmation.id } });
    return { status: now.status, duplicate: true, orderId: order.id };
  }
  await prisma.paymentConfirmationField.createMany({
    data: checked.values.map(({ field, value }) => ({
      confirmationId: confirmation.id,
      submission,
      key: field.key,
      label: field.label,
      type: field.type,
      value,
    })),
  });
  if (files.length) {
    await prisma.paymentConfirmationFile.updateMany({
      where: { id: { in: files.map((f) => f.id) }, confirmationId: confirmation.id, submission: 0 },
      data: { submission },
    });
    await flagReusedReceipt(order.id, order.accountId, confirmation.id, files.map((f) => f.sha256));
  }

  const reference = checked.values.find((v) => v.field.type === 'txid' || v.field.type === 'reference')?.value;
  const wasInfoRequest = confirmation.status === 'INFO_REQUESTED';
  if (wasInfoRequest || isComplete(def, { formSubmitted: true, channelsOpened: confirmation.channelsOpened }) || confirmation.status === 'SUBMITTED') {
    const result = await complete(order, { ...confirmation, submission }, { reference, channel: undefined, submission, resubmitted: wasInfoRequest || confirmation.status === 'SUBMITTED' });
    return { ...result, orderId: order.id };
  }
  await event(order.id, 'confirmation_saved', 'buyer', 'Buyer filled in the form; a required channel is still to be opened.');
  return { status: confirmation.status, orderId: order.id };
}

/** Requirements met: put it in front of the merchant. */
async function complete(
  order: Order & { product: Product },
  confirmation: PaymentConfirmation,
  input: { reference?: string; channel?: Channel; submission: number; resubmitted?: boolean },
): Promise<{ status: ConfirmationStatus }> {
  await prisma.paymentConfirmation.update({
    where: { id: confirmation.id },
    data: { status: 'SUBMITTED', submittedAt: new Date() },
  });
  // Finished by a channel click after the form was already sent: the
  // reference the buyer typed still goes to the order and the reuse check.
  const reference = input.reference ?? (await latestReference(confirmation.id, input.submission));
  await event(
    order.id,
    input.resubmitted ? 'confirmation_resubmitted' : 'confirmation_submitted',
    'buyer',
    input.channel
      ? `Buyer is confirming by ${CHANNEL_NAMES[input.channel]}. Look for a message quoting the Payment ID.`
      : input.resubmitted
        ? `Buyer sent updated details (submission ${input.submission}).`
        : 'Buyer submitted the confirmation form.',
    { submission: input.submission, channel: input.channel ?? null },
  );
  // Moves the order to awaiting verification, flags a reused reference,
  // notifies the merchant and fires the webhook. Never marks it paid.
  await claimPayment(order.id, {
    reference,
    channel: input.channel ?? 'checkout',
    note: input.resubmitted ? 'Buyer sent more information for review.' : undefined,
  });
  return { status: 'SUBMITTED' };
}

async function latestReference(confirmationId: string, submission: number): Promise<string | undefined> {
  if (submission < 1) return undefined;
  const rows = await prisma.paymentConfirmationField.findMany({
    where: { confirmationId, submission, type: { in: ['txid', 'reference'] } },
    orderBy: { createdAt: 'asc' },
    take: 2,
  });
  return (rows.find((r) => r.type === 'txid') ?? rows[0])?.value || undefined;
}

// ---------------------------------------------------------------- receipts

/** The rules a payment runs under right now: no upload while storage is off. */
function rules(confirmation: Pick<PaymentConfirmation, 'definition'>): ProfileDefinition {
  const def = parseDefinition(confirmation.definition);
  return storageConfigured() ? def : withoutUpload(def);
}

/** Whether receipt uploads work at all here, for pages that offer them. */
export { storageConfigured };

/**
 * A buyer attaching a receipt. Stored straight away, privately; it becomes
 * part of the evidence only when the form it belongs to is sent.
 */
export async function uploadReceipt(
  nonce: string,
  file: { bytes: Buffer; name: string },
): Promise<{ id: string; name: string; size: number; type: string }> {
  if (!storageConfigured()) throw new ConfirmationError('Receipts cannot be uploaded for this payment.', 409);
  const { order, confirmation } = await openOrderByNonce(nonce);
  if (order.status === 'PAID') throw new ConfirmationError('This payment is already confirmed.', 409);
  if (confirmation.status === 'EXPIRED') throw new ConfirmationError('The time to confirm this payment has run out. Contact the seller.', 410);
  if (!BUYER_CAN_SUBMIT.includes(confirmation.status)) throw new ConfirmationError('The seller is already reviewing your payment.', 409);
  if (rules(confirmation).upload === 'off') throw new ConfirmationError('This payment does not take receipts.', 409);

  if (!file.bytes.length) throw new ConfirmationError('That file is empty.');
  if (file.bytes.length > FILE_LIMITS.maxBytes) throw new ConfirmationError('That file is over 4 MB. Send a screenshot or a smaller PDF.', 413);
  const type = sniffType(file.bytes);
  if (!type) throw new ConfirmationError('Send a photo or screenshot (JPG, PNG, WebP) or a PDF.', 415);
  const used = await prisma.paymentConfirmationFile.count({ where: { confirmationId: confirmation.id } });
  if (used >= FILE_LIMITS.perConfirmation) throw new ConfirmationError('Too many files for this payment. Contact the seller.', 429);

  const id = randomUUID().replace(/-/g, '');
  const key = storageKey(order.accountId, confirmation.id, id, type.ext);
  await putObject(key, file.bytes, type.mime);
  const row = await prisma.paymentConfirmationFile.create({
    data: {
      id,
      accountId: order.accountId,
      confirmationId: confirmation.id,
      storageKey: key,
      name: safeFileName(file.name, type.ext),
      contentType: type.mime,
      size: file.bytes.length,
      sha256: createHash('sha256').update(file.bytes).digest('hex'),
    },
  });
  return { id: row.id, name: row.name, size: row.size, type: row.contentType };
}

/** A sent receipt, for the store that owns it. Unsent uploads stay private to the buyer. */
/**
 * Housekeeping for the sweep: a file a buyer attached but never sent is
 * deleted after two days, from storage first, then its row. A file that
 * storage will not delete keeps its row and is tried again next time.
 */
export async function pruneUnsentReceipts(limit = 200): Promise<{ deleted: number; failed: number }> {
  if (!storageConfigured()) return { deleted: 0, failed: 0 };
  const stale = await prisma.paymentConfirmationFile.findMany({
    where: { submission: 0, createdAt: { lt: new Date(Date.now() - 2 * 86_400_000) } },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true, storageKey: true },
  });
  let deleted = 0;
  let failed = 0;
  for (const f of stale) {
    try {
      await deleteObject(f.storageKey);
      await prisma.paymentConfirmationFile.deleteMany({ where: { id: f.id, submission: 0 } });
      deleted += 1;
    } catch (error) {
      failed += 1;
      console.warn('[receipts] could not delete an unsent file', f.id, error instanceof Error ? error.message : error);
    }
  }
  return { deleted, failed };
}

export async function openReceipt(fileId: string, accountId: string) {
  const file = await prisma.paymentConfirmationFile.findFirst({ where: { id: fileId, accountId, submission: { gt: 0 } } });
  if (!file) return null;
  const body = await getObject(file.storageKey);
  return body ? { body, file } : null;
}

/** The same receipt image sent for two orders is a strong sign of a copied proof. */
async function flagReusedReceipt(orderId: string, accountId: string, confirmationId: string, hashes: string[]) {
  const other = await prisma.paymentConfirmationFile.findFirst({
    where: { accountId, sha256: { in: hashes }, confirmationId: { not: confirmationId }, submission: { gt: 0 } },
    select: { confirmation: { select: { order: { select: { ref: true } } } } },
  });
  if (!other) return;
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { riskScore: true, meta: true } });
  if (!order) return;
  const meta = (order.meta && typeof order.meta === 'object' ? order.meta : {}) as Record<string, unknown>;
  const risk = (meta.risk && typeof meta.risk === 'object' ? meta.risk : {}) as Record<string, unknown>;
  const reasons = (Array.isArray(risk.reasons) ? risk.reasons : []) as Prisma.InputJsonValue[];
  const label = `The same receipt file was already sent for order ${other.confirmation.order.ref}.`;
  await prisma.order.update({
    where: { id: orderId },
    data: {
      riskScore: Math.max(order.riskScore ?? 0, 80),
      riskLevel: 'high',
      meta: { ...meta, risk: { ...risk, reasons: [...reasons, { code: 'receipt_reused', points: 80, label }] } } as Prisma.InputJsonObject,
      events: { create: { type: 'risk_flagged', actor: 'system', note: label } },
    },
  });
}

// ---------------------------------------------------------------- merchant decisions

async function ownConfirmation(id: string, accountId: string) {
  const c = await prisma.paymentConfirmation.findFirst({
    where: { id, accountId },
    include: { order: { include: { product: true } } },
  });
  if (!c) throw new ConfirmationError('Confirmation not found.', 404);
  return c;
}

/** Opening a submitted confirmation marks it as being reviewed. */
export async function startReview(id: string, accountId: string, actor: string): Promise<void> {
  const c = await ownConfirmation(id, accountId);
  const moved = await prisma.paymentConfirmation.updateMany({ where: { id: c.id, status: 'SUBMITTED' }, data: { status: 'UNDER_REVIEW' } });
  if (moved.count) await event(c.orderId, 'review_started', actor, 'Review started.');
}

export async function approve(id: string, accountId: string, actor: string, note = ''): Promise<void> {
  const c = await ownConfirmation(id, accountId);
  if (c.status === 'APPROVED') return;
  if (!OPEN.includes(c.status)) throw new ConfirmationError('This confirmation is closed.', 409);
  if (['CANCELLED', 'REFUNDED'].includes(c.order.status)) throw new ConfirmationError('That order is closed.', 409);

  const moved = await prisma.paymentConfirmation.updateMany({
    where: { id: c.id, status: { in: OPEN } },
    data: { status: 'APPROVED', decidedBy: actor, decidedAt: new Date(), decisionNote: note.slice(0, 1000) || null },
  });
  if (!moved.count) return;
  await event(c.orderId, 'confirmation_approved', actor, note ? `Payment evidence approved: ${note}` : 'Payment evidence approved.');
  await markPaid(c.orderId, { actor, note: `Approved by ${actor} after reviewing the buyer's confirmation.` });
}

export async function reject(id: string, accountId: string, actor: string, reason: string): Promise<void> {
  const c = await ownConfirmation(id, accountId);
  if (!OPEN.includes(c.status)) throw new ConfirmationError('This confirmation is closed.', 409);
  if (c.order.status === 'PAID') throw new ConfirmationError('That order is already paid. Refund it from the order page instead.', 409);
  const text = reason.trim().slice(0, 1000);
  if (!text) throw new ConfirmationError('Say why, so the buyer knows what went wrong.');

  const moved = await prisma.paymentConfirmation.updateMany({
    where: { id: c.id, status: { in: OPEN } },
    data: { status: 'REJECTED', decidedBy: actor, decidedAt: new Date(), decisionNote: text },
  });
  if (!moved.count) return;
  await event(c.orderId, 'confirmation_rejected', actor, `Payment evidence rejected: ${text}`);
  await markCancelled(c.orderId, actor);
  await tellBuyer(c.order, 'confirmation.rejected', 'Your payment could not be confirmed', `The seller could not confirm your payment for ${c.order.product.name}.`, text, false);
}

export async function requestInformation(id: string, accountId: string, actor: string, message: string): Promise<void> {
  const c = await ownConfirmation(id, accountId);
  if (!['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_SUBMISSION'].includes(c.status)) {
    throw new ConfirmationError('You can only ask for more on a confirmation that is still open.', 409);
  }
  const text = message.trim().slice(0, 1000);
  if (!text) throw new ConfirmationError('Write what you need from the buyer.');

  const def = parseDefinition(c.definition);
  await prisma.paymentConfirmation.update({
    where: { id: c.id },
    data: {
      status: 'INFO_REQUESTED',
      infoRequest: text,
      // A fresh window to answer, if the method has a limit at all.
      expiresAt: def.expiryHours ? new Date(Date.now() + def.expiryHours * 3_600_000) : c.expiresAt,
    },
  });
  await event(c.orderId, 'info_requested', actor, `Asked the buyer for more information: ${text}`);
  await tellBuyer(c.order, 'confirmation.info_requested', 'The seller needs a little more information', `To confirm your payment for ${c.order.product.name}, the seller asks:`, text, true);
}

async function tellBuyer(
  order: Order & { product: Product },
  event: 'confirmation.rejected' | 'confirmation.info_requested',
  subject: string,
  intro: string,
  detail: string,
  withLink: boolean,
) {
  const ctx = await loadMerchantContext(order.accountId);
  const store = ctx.notifications.storeName || ctx.account.name;
  const link = `${(await storeOrigin(order.accountId)).origin}/pay/${order.nonce}`;
  await sendEmail({
    to: order.buyerEmail,
    subject: `${subject} · ${store}`,
    fromName: ctx.notifications.fromName || store,
    replyTo: ctx.notifications.supportEmail || undefined,
    html: `<p>Hi ${escapeHtml(order.buyerName)},</p>
<p>${escapeHtml(intro)}</p>
<blockquote style="margin:12px 0;padding:10px 14px;border-left:3px solid #ccc">${escapeHtml(detail).replace(/\n/g, '<br>')}</blockquote>
<p>Payment ID: <strong>${escapeHtml(order.paymentId ?? order.ref)}</strong> · Order ${escapeHtml(order.ref)}</p>
${withLink ? `<p><a href="${link}">Send the details</a></p>` : ''}
<p>${escapeHtml(store)}</p>`,
    // A second request for information is a new message; the same one twice is not.
    track: { accountId: order.accountId, event, key: `${event}:${order.id}:${createHash('sha256').update(detail).digest('hex').slice(0, 16)}` },
  }).catch(() => false);
}
