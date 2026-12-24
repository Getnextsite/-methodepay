import 'server-only';
import { createHmac, randomUUID } from 'node:crypto';
import dns from 'node:dns/promises';
import type { Domain } from '@prisma/client';
import { auditRow } from '../audit';
import { safeEqual, sha256 } from '../crypto';
import { prisma } from '../db';
import { entitlementsFor } from '../entitlements';
import { env } from '../env';
import { loadMerchantContext } from '../gateway/context';
import { notifyMerchantAlert } from '../notifier';
import { postPublic } from '../public-post';
import { addToHosting, hostingAutomatic, removeFromHosting, type DnsRecord } from './hosting';
import { parseHostname } from './hostname';
import { ourHosts } from './origin';

/**
 * A store's own checkout domain.
 *
 * `verifiedAt` means "working now": set once the owner proved the name is
 * theirs and a real HTTPS request to it came back from this app, cleared when
 * that stops. Links use the domain only while it is set.
 */

/** Everything that reaches outside, so a test can stand in for it. */
export const net = {
  txt: async (name: string): Promise<string[]> => {
    const resolver = new dns.Resolver({ timeout: 2500, tries: 2 });
    return (await resolver.resolveTxt(name).catch(() => [] as string[][])).map((parts) => parts.join(''));
  },
  post: (url: string, body: string) => postPublic(url, body, { 'Content-Type': 'text/plain' }, { timeoutMs: 8000 }),
  wait: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
};

export const proofName = (host: string) => `_methodepay.${host}`;

/** The same for one store and name every time, so removing and adding again needs no new record. */
export const proofFor = (accountId: string, host: string) =>
  `methodepay-${createHmac('sha256', `${env.encryptionKey}:domain`).update(`${accountId}\n${host}`).digest('hex').slice(0, 32)}`;

const proven = async (host: string, token: string) => (await net.txt(proofName(host))).some((v) => v.trim() === token);

/** What the domain answers when asked whether it is ours. Read from the database, which every copy of the app shares. */
export const answerFor = (verifyToken: string, question: string) => sha256(`${question}\n${verifyToken}`);

async function answers(row: Pick<Domain, 'hostname' | 'verifyToken'>): Promise<boolean> {
  const question = randomUUID();
  const res = await net.post(`https://${row.hostname}/api/domain-check`, question).catch(() => null);
  return Boolean(res && res.status === 200 && safeEqual(res.body.trim(), answerFor(row.verifyToken, question)));
}

/** Whether we can reach anything at all. Without this, our own bad minute would switch every store's domain off. */
async function weAreOnline(): Promise<boolean> {
  const res = await net.post(`${env.appUrl}/api/domain-check`, 'x').catch(() => null);
  return Boolean(res && res.status < 500);
}

export type AddResult = { host: string; error?: undefined } | { error: string; record?: DnsRecord };

export async function addDomain(accountId: string, raw: string, actor: string): Promise<AddResult> {
  const parsed = parseHostname(raw, ourHosts());
  if (parsed.error !== undefined) return { error: parsed.error };
  const { host } = parsed;
  const verifyToken = proofFor(accountId, host);
  if (await prisma.domain.findFirst({ where: { accountId } })) return { error: 'Remove your current address first. A store has one.' };

  const held = await prisma.domain.findUnique({ where: { hostname: host } });
  // Typing a name claims nothing. Whoever controls its DNS gets it, even from a store that has it now.
  if (held && !(await proven(host, verifyToken))) {
    return {
      error: 'Another store has already added this address. If the domain is yours, create this record, wait a few minutes and try again.',
      record: { type: 'TXT', name: proofName(host), value: verifyToken },
    };
  }
  try {
    await prisma.$transaction([
      ...(held ? [prisma.domain.deleteMany({ where: { id: held.id } }), prisma.auditLog.create({ data: auditRow(held.accountId, 'system', { action: 'domain.lost', target: host, note: `${host} was proven to belong to another store.` }) })] : []),
      prisma.domain.create({ data: { accountId, hostname: host, verifyToken } }),
      prisma.auditLog.create({ data: auditRow(accountId, actor, { action: 'domain.added', target: host, note: `${host} was added as the checkout address.` }) }),
    ]);
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') return { error: 'Someone else added this address at the same moment. Try again.' };
    throw error;
  }
  return { host };
}

export async function removeDomain(accountId: string, actor: string): Promise<string | null> {
  const row = await prisma.domain.findFirst({ where: { accountId } });
  if (!row) return null;
  await prisma.$transaction([
    prisma.domain.deleteMany({ where: { id: row.id, accountId } }),
    prisma.auditLog.create({ data: auditRow(accountId, actor, { action: 'domain.removed', target: row.hostname, note: `${row.hostname} was removed. Links use the MethodePay address again.` }) }),
  ]);
  await removeFromHosting(row.hostname);
  return row.hostname;
}

export type Check =
  | { state: 'live' }
  | { state: 'proof' }
  | { state: 'records'; records: DnsRecord[] }
  | { state: 'hosting'; error: string }
  /** Proven, but not answering yet. `manual`: we have to add it at the host ourselves. */
  | { state: 'waiting'; manual: boolean }
  | { state: 'unsure' };

/** Looks at the domain as it is now and records the result. Safe to repeat. */
export async function checkDomain(row: Domain): Promise<Check> {
  if (row.verifiedAt) {
    if (await answers(row)) return { state: 'live' };
    await net.wait(3000);
    if (await answers(row)) return { state: 'live' };
    if (!(await weAreOnline())) return { state: 'unsure' };
    const { count } = await prisma.domain.updateMany({ where: { id: row.id, verifiedAt: row.verifiedAt }, data: { verifiedAt: null } });
    if (count) await tell(row, 'domain.down', `${row.hostname} stopped working`, [`Your checkout address ${row.hostname} no longer reaches MethodePay, usually because its DNS record was changed or the domain expired.`, 'New links use your MethodePay address until it works again. Links you already shared on your own address will not open.']);
  }

  if (!(await proven(row.hostname, row.verifyToken))) return { state: 'proof' };
  const hosting = await addToHosting(row.hostname);
  if (hosting.state === 'records') return hosting;
  if (hosting.state === 'error') return { state: 'hosting', error: hosting.error };
  if (!(await answers(row))) return { state: 'waiting', manual: hosting.state === 'manual' };

  const { count } = await prisma.domain.updateMany({ where: { id: row.id, verifiedAt: null }, data: { verifiedAt: new Date() } });
  if (count) await tell(row, 'domain.live', `${row.hostname} is working`, [`Your checkout now opens on ${row.hostname}. New links and emails to buyers use it. Links you shared before keep working.`]);
  return { state: 'live' };
}

async function tell(row: Domain, action: string, subject: string, lines: string[]) {
  await prisma.auditLog.create({ data: auditRow(row.accountId, 'system', { action, target: row.hostname, note: `${subject}.` }) });
  const ctx = await loadMerchantContext(row.accountId);
  await notifyMerchantAlert(ctx, subject, lines, { href: `${env.appUrl}/dashboard/domain`, label: 'See your checkout address' }).catch(() => false);
}

/** Proven domains the platform owner still has to add at the host by hand. */
export async function domainsToAddByHand(): Promise<{ hostname: string; store: string }[]> {
  if (hostingAutomatic()) return [];
  const rows = await prisma.domain.findMany({ where: { verifiedAt: null, account: { suspendedAt: null } }, include: { account: { select: { name: true, planTier: true, trialEndsAt: true } } }, orderBy: { createdAt: 'desc' }, take: 30 });
  const checked = await Promise.all(rows.map(async (r) => (entitlementsFor(r.account).customDomain && (await proven(r.hostname, r.verifyToken)) ? { hostname: r.hostname, store: r.account.name } : null)));
  return checked.filter((r) => r !== null);
}

/** Cron: every domain in use or waiting to be. */
export async function checkAllDomains(): Promise<{ checked: number; live: number }> {
  const rows = await prisma.domain.findMany({ where: { account: { suspendedAt: null } }, include: { account: { select: { planTier: true, trialEndsAt: true } } }, take: 1000 });
  const due = rows.filter((r) => entitlementsFor(r.account).customDomain);
  let live = 0;
  for (let i = 0; i < due.length; i += 10) {
    const results = await Promise.all(due.slice(i, i + 10).map(({ account: _, ...row }) => checkDomain(row).catch(() => null)));
    live += results.filter((r) => r?.state === 'live').length;
  }
  return { checked: due.length, live };
}
