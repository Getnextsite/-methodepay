import 'server-only';
import { prisma } from '@/lib/db';
import { hasAds, readAdSettings, type AdSettings } from './settings';

/** A sale is reported when the buyer sees it paid. Older orders are not today's news. */
const FRESH_MS = 7 * 24 * 60 * 60 * 1000;

/** The store's ad accounts, or null. Tracking must never stop a checkout, so a failure reads as "none". */
export async function loadAds(accountId: string): Promise<AdSettings | null> {
  try {
    const row = await prisma.storeTracking.findUnique({ where: { accountId } });
    const settings = readAdSettings(row?.settings);
    return hasAds(settings) ? settings : null;
  } catch (error) {
    console.error('ad tracking settings unavailable', error instanceof Error ? error.name : '');
    return null;
  }
}

export async function paidRecently(orderId: string, now = new Date()): Promise<boolean> {
  const event = await prisma.orderEvent.findFirst({ where: { orderId, type: 'paid' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  return Boolean(event && now.getTime() - event.createdAt.getTime() < FRESH_MS);
}
