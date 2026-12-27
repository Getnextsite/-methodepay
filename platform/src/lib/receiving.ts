import 'server-only';
import type { Account } from '@prisma/client';
import { hasPlan } from './entitlements';
import { billingConfigured } from './env';
import { METHOD_DEFINITIONS } from './gateway/registry';
import type { AvailableMethod } from './gateway/types';

/**
 * Whether buyers can pay this store. Without a plan its checkouts are a
 * preview. While plans cannot be bought on this deployment nothing is held
 * back, because the merchant would have no way out.
 */
export function takesPayments(account: Pick<Account, 'planTier' | 'trialEndsAt'>): boolean {
  return !billingConfigured() || hasPlan(account);
}

/** Every method MethodePay has, for a preview: names only, nothing a buyer could pay to. */
export function previewMethods(): AvailableMethod[] {
  return METHOD_DEFINITIONS.map((def) => ({
    key: def.key,
    label: def.defaultLabel,
    description: def.defaultDescription,
    group: def.group,
    flow: def.flow,
    tone: def.tone,
    iconUrl: null,
    recommended: false,
    manualSlot: null,
    requiresGiftCard: false,
    minCents: 0,
    chat: null,
    kycNotice: null,
  }));
}
