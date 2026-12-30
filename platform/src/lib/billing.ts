import 'server-only';
import Stripe from 'stripe';
import type { PlanTier } from '@prisma/client';
import { prisma } from './db';
import { createOrder } from './orders';
import { createStorePlanCheckout, openPlanLink, planOrdersWhere, planPaymentWays } from './plan-store';
import { PLAN_PRICING } from './entitlements';
import { env, freemiusConfigured, stripeBillingConfigured } from './env';
import {
  createFreemiusCheckout,
  FREEMIUS_PORTAL_URL,
  type BillingInterval as FreemiusInterval,
} from './freemius';

/**
 * Platform billing: what merchants pay us.
 *
 * Kept entirely separate from the merchant Stripe keys used to take buyer
 * payments. Two different accounts, two different clients, two different
 * webhook endpoints — mixing them would mean one misconfigured key could route
 * a buyer payment into our account, or our subscription charge into theirs.
 */

let client: Stripe | null = null;

export function platformStripe(): Stripe | null {
  if (!stripeBillingConfigured()) return null;
  if (!client) {
    client = new Stripe(env.platformStripeSecret, { apiVersion: '2024-12-18.acacia' });
  }
  return client;
}

export type BillingInterval = FreemiusInterval;
export type BillingProvider = 'freemius' | 'stripe' | 'store' | 'none';

/**
 * Which processor takes the money.
 *
 * Freemius wins when both are configured, because it is the one that also
 * handles tax, invoicing and the customer portal — running both at once would
 * mean two systems able to set the same account tier, and no way to say which
 * was right when they disagreed.
 */
export function billingProvider(): BillingProvider {
  if (freemiusConfigured()) return 'freemius';
  if (stripeBillingConfigured()) return 'stripe';
  if (env.planStoreSlug) return 'store';
  return 'none';
}

export async function ownerEmail(accountId: string): Promise<string> {
  const membership = await prisma.membership.findFirst({
    where: { accountId, role: 'OWNER' },
    select: { user: { select: { email: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return membership?.user.email ?? '';
}

export function priceIdFor(tier: Exclude<PlanTier, 'FREE'>, interval: BillingInterval): string {
  return env.stripePrices[tier][interval];
}

/** Reverse lookup, for the webhook: which tier does this price represent? */
export function tierForPrice(priceId: string): { tier: PlanTier; interval: BillingInterval } | null {
  const prices = env.stripePrices;
  for (const tier of ['STARTER', 'PROFESSIONAL', 'AGENCY'] as const) {
    for (const interval of ['month', 'year'] as const) {
      if (prices[tier][interval] && prices[tier][interval] === priceId) {
        return { tier, interval };
      }
    }
  }
  return null;
}

async function ensureCustomer(accountId: string): Promise<string | null> {
  const stripe = platformStripe();
  if (!stripe) return null;

  const [account, record] = await Promise.all([
    prisma.account.findUniqueOrThrow({
      where: { id: accountId },
      include: { memberships: { where: { role: 'OWNER' }, include: { user: true }, take: 1 } },
    }),
    prisma.billingSubscription.findUnique({ where: { accountId } }),
  ]);

  if (record?.stripeCustomerId) return record.stripeCustomerId;

  const owner = account.memberships[0]?.user;
  const customer = await stripe.customers.create({
    name: account.name,
    email: owner?.email,
    metadata: { methodepay_account: accountId, methodepay_slug: account.slug },
  });

  await prisma.billingSubscription.upsert({
    where: { accountId },
    create: { accountId, stripeCustomerId: customer.id, tier: account.planTier },
    update: { stripeCustomerId: customer.id },
  });

  return customer.id;
}

/** Where choosing a plan leads: our own plan checkout, or the processor's. */
export async function planCheckoutUrl(accountId: string, tier: Exclude<PlanTier, 'FREE'>, interval: BillingInterval): Promise<{ url?: string; error?: string }> {
  if (billingProvider() === 'store') return { url: `/dashboard/billing/checkout?plan=${tier.toLowerCase()}&interval=${interval}` };
  return createPlanCheckout(accountId, tier, interval);
}

/**
 * Orders a plan to be paid over WhatsApp. The order waits until the platform
 * owner confirms the money arrived. One already waiting for the same plan is
 * used again, so pressing twice does not make two.
 */
export async function orderPlanOnWhatsapp(
  account: { id: string; name: string },
  tier: Exclude<PlanTier, 'FREE'>,
  interval: BillingInterval,
  phone: string,
): Promise<{ orderId?: string; error?: string }> {
  if (billingProvider() !== 'store') return { error: 'Plans are not sold over WhatsApp here.' };
  const waiting = await prisma.order.findFirst({
    where: { ...planOrdersWhere(account.id), product: { paymentLink: { externalId: `plan:${account.id}:${tier}:${interval}` } }, amountCents: PLAN_PRICING[tier][interval], paymentMethod: 'whatsapp', status: 'AWAITING_VERIFICATION' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, buyerPhone: true },
  });
  if (waiting) {
    if (phone && phone !== waiting.buyerPhone) await prisma.order.update({ where: { id: waiting.id }, data: { buyerPhone: phone } });
    return { orderId: waiting.id };
  }
  if (!(await planPaymentWays(PLAN_PRICING[tier][interval])).whatsapp) return { error: 'WhatsApp is not available right now. Use another way to pay.' };

  const email = await ownerEmail(account.id);
  const { link, error } = await openPlanLink(account.id, tier, interval, email);
  if (!link) return { error };
  const product = await prisma.product.findUniqueOrThrow({ where: { id: link.productId } });
  const order = await createOrder({
    accountId: link.accountId,
    product,
    paymentLink: { id: link.id, token: link.token, externalId: link.externalId, metadata: link.metadata },
    buyerName: account.name,
    buyerEmail: email,
    buyerPhone: phone,
    paymentMethod: 'whatsapp',
  });
  await prisma.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status: 'AWAITING_VERIFICATION' } });
  return { orderId: order.id };
}

export async function createPlanCheckout(
  accountId: string,
  tier: Exclude<PlanTier, 'FREE'>,
  interval: BillingInterval,
): Promise<{ url?: string; error?: string }> {
  if (billingProvider() === 'freemius') {
    return createFreemiusCheckout(tier, interval, await ownerEmail(accountId));
  }
  if (billingProvider() === 'store') return createStorePlanCheckout(accountId, tier, interval, await ownerEmail(accountId));

  const stripe = platformStripe();
  if (!stripe) {
    return { error: 'Billing is not configured on this deployment yet.' };
  }

  const price = priceIdFor(tier, interval);
  if (!price) {
    return {
      error: `No Stripe price is configured for ${tier} ${interval}ly. Set the matching STRIPE_PRICE_* variable.`,
    };
  }

  const customer = await ensureCustomer(accountId);
  if (!customer) return { error: 'Could not create a billing customer.' };

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      line_items: [{ price, quantity: 1 }],
      allow_promotion_codes: true,
      // The account id travels on the subscription so the webhook never has to
      // guess which tenant a payment belongs to.
      subscription_data: { metadata: { methodepay_account: accountId } },
      metadata: { methodepay_account: accountId, methodepay_tier: tier },
      success_url: `${env.appUrl}/dashboard/billing?upgraded=1`,
      cancel_url: `${env.appUrl}/dashboard/billing`,
    });
    return { url: session.url ?? undefined };
  } catch (error) {
    return {
      error:
        error instanceof Stripe.errors.StripeError
          ? `Stripe refused the checkout: ${error.message}`
          : 'Could not reach Stripe.',
    };
  }
}

/** The provider-hosted portal: card changes, invoices, cancellation. */
export async function createBillingPortal(accountId: string): Promise<{ url?: string; error?: string }> {
  // Freemius runs one portal for every product a customer has bought, signed
  // into with the email they paid with. There is no per-account session to
  // mint, so the link is the same for everybody.
  if (billingProvider() === 'freemius') return { url: FREEMIUS_PORTAL_URL };

  const stripe = platformStripe();
  if (!stripe) return { error: 'Billing is not configured on this deployment yet.' };

  const record = await prisma.billingSubscription.findUnique({ where: { accountId } });
  if (!record?.stripeCustomerId) {
    return { error: 'There is no billing record for this store yet. Choose a plan first.' };
  }

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: record.stripeCustomerId,
      return_url: `${env.appUrl}/dashboard/billing`,
    });
    return { url: session.url };
  } catch {
    return { error: 'Could not open the billing portal.' };
  }
}

const STATUS_MAP: Record<string, 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'INCOMPLETE'> = {
  trialing: 'TRIALING',
  active: 'ACTIVE',
  past_due: 'PAST_DUE',
  unpaid: 'PAST_DUE',
  canceled: 'CANCELED',
  incomplete: 'INCOMPLETE',
  incomplete_expired: 'CANCELED',
  paused: 'CANCELED',
};

/**
 * Apply a Stripe subscription to an account.
 *
 * A lapsed subscription drops the account to FREE. Nothing is deleted, but its
 * checkouts become previews until a plan is bought (see receiving.ts).
 */
export async function syncSubscription(subscription: Stripe.Subscription): Promise<void> {
  const accountId =
    subscription.metadata?.methodepay_account ??
    (typeof subscription.customer === 'string'
      ? (
          await prisma.billingSubscription.findUnique({
            where: { stripeCustomerId: subscription.customer },
            select: { accountId: true },
          })
        )?.accountId
      : undefined);

  if (!accountId) {
    console.error('[billing] subscription with no resolvable account', subscription.id);
    return;
  }

  const priceId = subscription.items.data[0]?.price.id ?? '';
  const mapped = tierForPrice(priceId);
  const status = STATUS_MAP[subscription.status] ?? 'INCOMPLETE';
  const entitled = status === 'ACTIVE' || status === 'TRIALING';
  const tier: PlanTier = entitled && mapped ? mapped.tier : 'FREE';

  await prisma.$transaction([
    prisma.billingSubscription.upsert({
      where: { accountId },
      create: {
        accountId,
        stripeCustomerId: typeof subscription.customer === 'string' ? subscription.customer : null,
        stripeSubscriptionId: subscription.id,
        stripePriceId: priceId,
        tier,
        status,
        interval: mapped?.interval ?? null,
        currentPeriodEnd: new Date(subscription.current_period_end * 1000),
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
      },
      update: {
        stripeSubscriptionId: subscription.id,
        stripePriceId: priceId,
        tier,
        status,
        interval: mapped?.interval ?? null,
        currentPeriodEnd: new Date(subscription.current_period_end * 1000),
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
      },
    }),
    prisma.account.update({
      where: { id: accountId },
      // A paid plan ends the trial clock; a lapse does not restart it.
      data: { planTier: tier, ...(entitled ? { trialEndsAt: null } : {}) },
    }),
  ]);
}
