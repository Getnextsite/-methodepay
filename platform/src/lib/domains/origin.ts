import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { prisma } from '../db';
import { env } from '../env';
import { entitlementsFor } from '../entitlements';
import { bareHost, productPath } from './hostname';

/**
 * Which address a buyer is on, and which one to send them to.
 *
 * Payment providers always call back on our own address. A store's DNS
 * mistake may cost it a pretty link, never a payment.
 */

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};
export const ourHosts = () => [hostOf(env.appUrl), hostOf(env.checkoutUrl)].filter(Boolean);

/** The store whose own domain this request came in on, or null on ours. */
export const storeOnThisHost = cache(async () => {
  const raw = ((await headers()).get('host') ?? '').trim().toLowerCase();
  const host = bareHost(raw);
  if (!host || host === 'localhost' || host.endsWith('.vercel.app') || ourHosts().includes(host)) return null;
  const row = await prisma.domain.findUnique({ where: { hostname: host }, select: { accountId: true, account: { select: { slug: true } } } });
  // The port only ever shows up on a development machine.
  return row ? { accountId: row.accountId, slug: row.account.slug, origin: `${raw === host ? 'https' : 'http'}://${raw}` } : null;
});

/** A store's domain shows that store and nobody else's. */
export async function belongsHere(accountId: string): Promise<boolean> {
  const store = await storeOnThisHost();
  return !store || store.accountId === accountId;
}

export async function onlyThisStore(accountId: string): Promise<void> {
  if (!(await belongsHere(accountId))) notFound();
}

/** Keeps a buyer on the address they are already on. */
export async function originHere(accountId: string): Promise<string> {
  const store = await storeOnThisHost();
  return store?.accountId === accountId ? store.origin : env.checkoutUrl;
}

/** The address to put in emails and links: the store's own once it works and the plan has it. */
export const storeOrigin = cache(async (accountId: string): Promise<{ origin: string; own: boolean }> => {
  const row = await prisma.domain.findFirst({
    where: { accountId, verifiedAt: { not: null } },
    orderBy: { verifiedAt: 'desc' },
    select: { hostname: true, account: { select: { planTier: true, trialEndsAt: true } } },
  });
  return row && entitlementsFor(row.account).customDomain ? { origin: `https://${row.hostname}`, own: true } : { origin: env.checkoutUrl, own: false };
});

export async function productLinks(account: { id: string; slug: string }): Promise<(productSlug: string) => string> {
  const { origin, own } = await storeOrigin(account.id);
  return (productSlug) => origin + productPath(own, account.slug, productSlug);
}
