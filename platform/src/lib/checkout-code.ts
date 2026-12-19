import 'server-only';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { prisma } from './db';
import { env } from './env';
import { safeEqual } from './crypto';
import { loadMerchantContext } from './gateway/context';
import { notifyBuyerCode } from './notifier';

/**
 * Email codes at checkout.
 *
 * The store decides who needs one (needsEmailCode); /api/checkout enforces it.
 * A right code buys a signed token tied to one store and one email address, so
 * a buyer cannot verify one inbox and order with another.
 */

const CODE_MINUTES = 15;
const TOKEN_MINUTES = 60;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 30;
const SENDS_PER_EMAIL = 4; // in CODE_MINUTES
const SENDS_PER_IP = 15; // in an hour, across every store

const mac = (purpose: string, body: string) =>
  createHmac('sha256', `${env.sessionSecret}:checkout-${purpose}`).update(body).digest('base64url');
const normal = (email: string) => email.trim().toLowerCase();

export type CodeResult<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };

export async function sendCheckoutCode(
  accountId: string,
  rawEmail: string,
  ip: string | null,
): Promise<CodeResult<{ minutes: number }>> {
  const email = normal(rawEmail);
  const now = Date.now();
  const [recent, fromIp] = await Promise.all([
    prisma.checkoutCode.findMany({
      where: { accountId, email, createdAt: { gte: new Date(now - CODE_MINUTES * 60_000) } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    }),
    ip ? prisma.checkoutCode.count({ where: { ip, createdAt: { gte: new Date(now - 3_600_000) } } }) : Promise.resolve(0),
  ]);
  if (recent[0] && now - recent[0].createdAt.getTime() < RESEND_SECONDS * 1000) {
    return { ok: false, status: 429, error: 'A code was just sent. Check your inbox, or wait 30 seconds to ask for another.' };
  }
  if (recent.length >= SENDS_PER_EMAIL || fromIp >= SENDS_PER_IP) {
    return { ok: false, status: 429, error: 'Too many codes requested. Please try again later.' };
  }

  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await prisma.checkoutCode.create({
    data: { id, accountId, email, ip, codeHash: mac('code', `${id}:${code}`), expiresAt: new Date(now + CODE_MINUTES * 60_000) },
  });
  const ctx = await loadMerchantContext(accountId);
  if (!(await notifyBuyerCode(ctx, email, code, CODE_MINUTES))) {
    return { ok: false, status: 502, error: 'We could not email you a code. Check the address and try again.' };
  }
  return { ok: true, minutes: CODE_MINUTES };
}

export async function checkCheckoutCode(
  accountId: string,
  rawEmail: string,
  code: string,
): Promise<CodeResult<{ token: string }>> {
  const email = normal(rawEmail);
  // Only the newest code counts, so asking for another retires the last one.
  const row = await prisma.checkoutCode.findFirst({ where: { accountId, email }, orderBy: { createdAt: 'desc' } });
  if (!row || row.usedAt || row.expiresAt <= new Date()) {
    return { ok: false, status: 400, error: 'That code has expired. Ask for a new one.' };
  }
  // Spend the attempt before comparing: parallel guesses cannot share one.
  const spent = await prisma.checkoutCode.updateMany({
    where: { id: row.id, usedAt: null, attempts: { lt: MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (!spent.count) return { ok: false, status: 429, error: 'Too many wrong codes. Ask for a new one.' };
  if (!safeEqual(row.codeHash, mac('code', `${row.id}:${code.trim()}`))) {
    return { ok: false, status: 400, error: 'That code is not right. Check the email and try again.' };
  }
  await prisma.checkoutCode.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  return { ok: true, token: emailToken(accountId, email) };
}

export function emailToken(accountId: string, email: string, now = Date.now()): string {
  const expires = now + TOKEN_MINUTES * 60_000;
  return `${expires}.${mac('token', `${accountId}|${normal(email)}|${expires}`)}`;
}

export function emailTokenValid(token: string | undefined, accountId: string, email: string, now = Date.now()): boolean {
  const [expires, signature] = (token ?? '').split('.');
  if (!signature || !/^\d{13}$/.test(expires) || Number(expires) <= now) return false;
  return safeEqual(signature, mac('token', `${accountId}|${normal(email)}|${expires}`));
}

/** A random browser id becomes a hash that only means something inside one store. */
export function deviceHashFor(accountId: string, deviceId: string): string {
  return mac('device', `${accountId}|${deviceId}`);
}

export async function pruneCheckoutCodes(): Promise<{ deleted: number }> {
  const { count } = await prisma.checkoutCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } });
  return { deleted: count };
}
