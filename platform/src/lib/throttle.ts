import 'server-only';
import { randomUUID } from 'node:crypto';
import { headers } from 'next/headers';
import { prisma } from './db';
import { sha256 } from './crypto';

/**
 * Counting attempts, so passwords and order references cannot be guessed at
 * speed. Kept in processed_events under "try:": the app runs in several places
 * at once and only the database is shared. Keys are hashed; no address or
 * email is stored.
 */

export const TOO_MANY = 'Too many attempts. Please wait a few minutes and try again.';
const KEEP_MS = 86_400_000;
const sourceOf = (what: string, key: string) => `try:${what}:${sha256(key).slice(0, 32)}`;

/** Count this attempt, then say whether it is over the limit. Counted first, so attempts sent together cannot all slip under it. */
export async function tooMany(what: string, key: string | null, limit: number, minutes: number): Promise<boolean> {
  if (!key) return false;
  const source = sourceOf(what, key);
  const since = new Date(Date.now() - minutes * 60_000);
  // Someone already far over the limit adds no more rows.
  if ((await prisma.processedEvent.count({ where: { source, createdAt: { gte: since } } })) > limit * 2) return true;
  await prisma.processedEvent.create({ data: { source, externalId: randomUUID() } });
  return (await prisma.processedEvent.count({ where: { source, createdAt: { gte: since } } })) > limit;
}

export async function forgetAttempts(what: string, key: string | null): Promise<void> {
  if (key) await prisma.processedEvent.deleteMany({ where: { source: sourceOf(what, key) } });
}

export async function pruneAttempts(): Promise<{ deleted: number }> {
  const { count } = await prisma.processedEvent.deleteMany({
    where: { source: { startsWith: 'try:' }, createdAt: { lt: new Date(Date.now() - KEEP_MS) } },
  });
  return { deleted: count };
}

/** The visitor's address, inside a page or server action. */
export async function visitorIp(): Promise<string | null> {
  return ((await headers()).get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 64) || null;
}
