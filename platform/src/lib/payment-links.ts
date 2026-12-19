import 'server-only';
import type { PaymentLink, Prisma } from '@prisma/client';
import { prisma } from './db';
import { randomToken } from './crypto';
import { env } from './env';

/**
 * One-off payment links. Each link owns a hidden "link-only" product, so the
 * buyer goes through the normal checkout and the order behaves like any other
 * (fraud screening, rails, webhooks, reports). The link adds what a product
 * does not have: an expiry, single use, a method allow-list and the
 * merchant's own reference and metadata.
 */

export type LinkStatus = 'active' | 'paid' | 'expired' | 'archived';

export const LINK_STATUS_LABEL: Record<LinkStatus, string> = {
  active: 'Active',
  paid: 'Paid',
  expired: 'Expired',
  archived: 'Archived',
};

export function linkUrl(token: string): string {
  return `${env.checkoutUrl}/l/${token}`;
}

export function linkStatus(link: Pick<PaymentLink, 'archivedAt' | 'expiresAt' | 'singleUse' | 'maxUses'>, paidOrders: number, now = new Date()): LinkStatus {
  if (link.archivedAt) return 'archived';
  if (link.singleUse && paidOrders > 0) return 'paid';
  if (!link.singleUse && link.maxUses && paidOrders >= link.maxUses) return 'paid';
  if (link.expiresAt && link.expiresAt <= now) return 'expired';
  return 'active';
}

/** Whether a new order may be started on this link right now, with the reason if not. */
export async function linkOpenForCheckout(link: PaymentLink): Promise<{ open: true } | { open: false; reason: string }> {
  const paid = await prisma.order.count({ where: { productId: link.productId, status: 'PAID' } });
  const status = linkStatus(link, paid);
  if (status === 'active') return { open: true };
  return {
    open: false,
    reason:
      status === 'paid'
        ? link.singleUse
          ? 'This payment link has already been paid.'
          : 'This payment link has reached its maximum number of payments.'
        : status === 'expired'
          ? 'This payment link has expired.'
          : 'This payment link is no longer active.',
  };
}

/** Restricts the rails a buyer sees to the ones the link allows (all, when it lists none). */
export function allowedOnLink<T extends { key: string }>(methods: T[], link: Pick<PaymentLink, 'methods'> | null): T[] {
  if (!link || link.methods.length === 0) return methods;
  return methods.filter((m) => link.methods.includes(m.key));
}

/** Public HTTPS only: a return URL must never point a buyer at a private network. */
export function safeBackUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  const privateHost =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(':');
  return privateHost ? null : url.toString().slice(0, 500);
}

export type NewLink = {
  title: string;
  description: string | null;
  amountCents: number;
  currency: string;
  methods: string[];
  customerName: string | null;
  customerEmail: string | null;
  externalId: string | null;
  metadata: Prisma.InputJsonValue;
  backUrl: string | null;
  singleUse: boolean;
  maxUses: number | null;
  expiresAt: Date | null;
};

export async function createPaymentLink(accountId: string, input: NewLink): Promise<PaymentLink> {
  const token = randomToken(18);
  return prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        accountId,
        name: input.title,
        slug: `link-${token.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20)}-${Date.now().toString(36)}`,
        description: input.description,
        priceCents: input.amountCents,
        currency: input.currency,
        active: true,
        linkOnly: true,
        thanksRedirectUrl: input.backUrl,
      },
    });
    return tx.paymentLink.create({
      data: {
        accountId,
        productId: product.id,
        token,
        title: input.title,
        description: input.description,
        amountCents: input.amountCents,
        currency: input.currency,
        methods: input.methods,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        externalId: input.externalId,
        metadata: input.metadata,
        backUrl: input.backUrl,
        singleUse: input.singleUse,
        maxUses: input.singleUse ? null : input.maxUses,
        expiresAt: input.expiresAt,
      },
    });
  });
}
