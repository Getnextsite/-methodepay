import 'server-only';
import { createHmac } from 'node:crypto';
import { prisma } from './db';
import { env } from './env';
import { hashPassword } from './auth';
import { safeEqual } from './crypto';
import { letter } from './letter';
import { sendEmail } from './notifier';

/**
 * Password reset links.
 *
 * Nothing is stored. The link is signed together with the password it
 * replaces, so it stops working the moment that password changes: one use, and
 * every older link dies with it.
 */
export const RESET_MINUTES = 30;

type Holder = { id: string; email: string; passwordHash: string };

const sign = (body: string, user: Holder) =>
  createHmac('sha256', `${env.sessionSecret}:password-reset`).update(`${body}\n${user.email}\n${user.passwordHash}`).digest('base64url');

export function resetToken(user: Holder, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: user.id, x: now + RESET_MINUTES * 60_000 })).toString('base64url');
  return `${body}.${sign(body, user)}`;
}

/** Whose link this is, or null when it is wrong, old or already used. */
export async function readResetToken(token: string) {
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined || token.length > 500) return null;
  let claim: { u?: unknown; x?: unknown };
  try {
    claim = JSON.parse(Buffer.from(body, 'base64url').toString()) ?? {};
  } catch {
    return null;
  }
  if (typeof claim.u !== 'string' || typeof claim.x !== 'number' || claim.x < Date.now()) return null;
  const user = await prisma.user.findUnique({ where: { id: claim.u }, select: { id: true, email: true, passwordHash: true, totpEnabledAt: true } });
  return user && safeEqual(sig, sign(body, user)) ? user : null;
}

/** Sets the new password and signs every device out. False when the link was used in the meantime. */
export async function applyPasswordReset(user: Holder, password: string): Promise<boolean> {
  const passwordHash = await hashPassword(password);
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({ where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash } });
    if (count) await tx.session.deleteMany({ where: { userId: user.id } });
    return count > 0;
  });
}


/** Mails a link if the address has an account. Run it after the reply, so timing does not say which. */
export async function sendResetLink(email: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, passwordHash: true } });
  if (!user) return;
  await sendEmail({
    to: user.email,
    fromName: 'MethodePay',
    subject: 'Reset your MethodePay password',
    html: letter(
      'Reset your password',
      `Use this link to choose a new password. It works once, for ${RESET_MINUTES} minutes.`,
      { label: 'Choose a new password', url: `${env.appUrl}/reset/${resetToken(user)}` },
      'If you did not ask for this, ignore this email. Your password stays as it is.',
    ),
  });
}

export async function sendPasswordChanged(email: string): Promise<void> {
  await sendEmail({
    to: email,
    fromName: 'MethodePay',
    subject: 'Your MethodePay password was changed',
    html: letter(
      'Your password was changed',
      'The password for your MethodePay account was just changed with a link sent to this address. Every device was signed out.',
      { label: 'I did not do this', url: `${env.appUrl}/forgot` },
      'If this was you, there is nothing to do.',
    ),
  });
}
