import 'server-only';
import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import { env } from './env';
import { prisma } from './db';
import { decryptSecret, sha256 } from './crypto';
import { normalizeRecoveryCode, verifyTotp } from './totp';

/**
 * Between a correct password and a correct code the user holds only this
 * short-lived signed cookie, never a session. It names the user and nothing
 * else, and it expires in five minutes.
 */

const PENDING_COOKIE = 'mp_2fa_pending';
const PENDING_SECONDS = 5 * 60;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

const key = () => new TextEncoder().encode(`2fa:${env.sessionSecret}`);

export async function startPendingTwoFactor(userId: string): Promise<void> {
  const token = await new SignJWT({ uid: userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${PENDING_SECONDS}s`)
    .sign(key());
  (await cookies()).set(PENDING_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: PENDING_SECONDS,
  });
}

export async function pendingTwoFactorUser(): Promise<string | null> {
  const token = (await cookies()).get(PENDING_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'] });
    return typeof payload.uid === 'string' ? payload.uid : null;
  } catch {
    return null;
  }
}

export async function clearPendingTwoFactor(): Promise<void> {
  (await cookies()).delete(PENDING_COOKIE);
}

export type CodeCheck = { ok: true; usedRecovery: boolean } | { ok: false; error: string };

/**
 * Checks an authenticator code or a recovery code for a user with 2FA on,
 * counting failures and locking further attempts for a while after five.
 */
export async function checkSecondFactor(userId: string, input: string): Promise<CodeCheck> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.totpEnabledAt || !user.totpSecretEnc) return { ok: false, error: 'Two-factor sign-in is not set up for this account.' };
  if (user.totpLockedUntil && user.totpLockedUntil > new Date()) {
    const minutes = Math.ceil((user.totpLockedUntil.getTime() - Date.now()) / 60_000);
    return { ok: false, error: `Too many wrong codes. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` };
  }

  // Spend the attempt before looking at the code: guesses sent together cannot share one.
  const lock = { totpFailures: 0, totpLockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) };
  const tooManyCodes: CodeCheck = { ok: false, error: `Too many wrong codes. Try again in ${LOCK_MINUTES} minutes.` };
  const unlocked = { id: user.id, OR: [{ totpLockedUntil: null }, { totpLockedUntil: { lte: new Date() } }] };
  const spent = await prisma.user.updateMany({ where: { ...unlocked, totpFailures: { lt: MAX_FAILURES } }, data: { totpFailures: { increment: 1 } } });
  if (!spent.count) {
    await prisma.user.updateMany({ where: unlocked, data: lock });
    return tooManyCodes;
  }

  const secret = decryptSecret(user.totpSecretEnc);
  let usedRecovery = false;
  let ok = Boolean(secret) && verifyTotp(secret, input);

  if (!ok) {
    const hash = sha256(normalizeRecoveryCode(input));
    if (normalizeRecoveryCode(input).length >= 10 && user.totpRecoveryHashes.includes(hash)) {
      ok = true;
      usedRecovery = true;
      await prisma.user.update({
        where: { id: user.id },
        data: { totpRecoveryHashes: user.totpRecoveryHashes.filter((h) => h !== hash) },
      });
    }
  }

  if (!ok) {
    const locked = await prisma.user.updateMany({ where: { id: user.id, totpFailures: { gte: MAX_FAILURES } }, data: lock });
    return locked.count ? tooManyCodes : { ok: false, error: 'That code is not right. Check your app and try again.' };
  }

  await prisma.user.update({ where: { id: user.id }, data: { totpFailures: 0, totpLockedUntil: null } });
  return { ok: true, usedRecovery };
}
