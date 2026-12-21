import 'server-only';
import { createHmac } from 'node:crypto';
import { cookies } from 'next/headers';
import { env } from './env';
import { safeEqual } from './crypto';

/**
 * Customer portal sessions.
 *
 * Buyers have no password. Clicking a link we mailed proves they own the
 * email, and opens every order placed with it. Quoting an order reference and
 * its email proves only that they know that order: anyone can place an order
 * with somebody else's email. So it opens that one order and nothing more.
 * Either way they get a signed, store-scoped token.
 * Nothing is stored server-side; the signature is the session.
 */
const COOKIE = 'mp_buyer';
const SESSION_DAYS = 30;
const LINK_MINUTES = 30;

/** `o`: the one order it opens, or '*' for every order of the email. */
type Payload = { p: 'session' | 'link'; a: string; e: string; x: number; o?: string };

function sign(body: string): string {
  return createHmac('sha256', `${env.sessionSecret}:buyer-portal`).update(body).digest('base64url');
}

function encode(payload: Payload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function decode(token: string, purpose: Payload['p']): Payload | null {
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqual(sig, sign(body))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as Payload;
    if (payload.p !== purpose || typeof payload.a !== 'string' || typeof payload.e !== 'string') return null;
    if (payload.x < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** A one-time-ish sign-in link token, valid for 30 minutes. */
export function linkToken(accountId: string, email: string): string {
  return encode({ p: 'link', a: accountId, e: email.toLowerCase(), x: Date.now() + LINK_MINUTES * 60_000 });
}

export function readLinkToken(token: string): { accountId: string; email: string } | null {
  const p = decode(token, 'link');
  return p ? { accountId: p.a, email: p.e } : null;
}

export async function startBuyerSession(accountId: string, email: string, orderId: string | '*'): Promise<void> {
  (await cookies()).set(COOKIE, encode({ p: 'session', a: accountId, e: email.toLowerCase(), o: orderId, x: Date.now() + SESSION_DAYS * 86_400_000 }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function endBuyerSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

/** Who is signed in at this store, and the one order they may see (null: all of theirs). */
export async function buyerFor(accountId: string): Promise<{ email: string; orderId: string | null } | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const p = decode(token, 'session');
  // Tokens from before this rule do not say what they open, so they open nothing.
  if (!p || p.a !== accountId || typeof p.o !== 'string') return null;
  return { email: p.e, orderId: p.o === '*' ? null : p.o };
}
