import 'server-only';
import type { Product } from '@prisma/client';
import { canUseMethod, entitlementsFor } from '../entitlements';
import { readConfig } from './config';
import { METHOD_DEFINITIONS, methodDefinition } from './registry';
import { isTestMode, TEST_MODE_HINT } from './test-mode';
import { onrampFloorUsd, onrampTagOffered } from './providers/provider-status';
import { onrampButton } from './onramp-buttons';
import { ONRAMP_API_HOST } from './onramp-hosts';
import { DEFAULT_WHATSAPP_TEMPLATE } from './whatsapp';
import type { AvailableMethod, MerchantContext, MethodConfig, MethodDefinition } from './types';

/**
 * Which rails a given buyer, on a given product, actually sees.
 *
 * Four filters stack, and the order matters:
 *   1. the merchant switched it on,
 *   2. the configuration is complete enough to take money,
 *   3. the plan allows it,
 *   4. the order and the buyer qualify (minimum, blocked country).
 *
 * The plugin only ever checked 1, 2 and 4, because a self-hosted plugin cannot
 * meaningfully enforce 3. Hosted, 3 is the business model, so it is enforced
 * here — the one code path every checkout render goes through — rather than in
 * the dashboard that draws the toggle.
 */
export function resolveMethods(
  ctx: MerchantContext,
  product: Product,
  opts: { buyerCountry?: string | null; /** The highest this order can reach; the product's price by default. */ amountCents?: number } = {},
): AvailableMethod[] {
  const ent = entitlementsFor(ctx.account);
  const byKey = new Map(ctx.methods.map((m) => [m.key, m]));
  const totalUsd = (opts.amountCents ?? product.priceCents) / 100;
  const country = (opts.buyerCountry ?? '').toUpperCase();
  const kycMethods = asStringArray(ctx.profile.kycNoticeMethods);
  const out: AvailableMethod[] = [];

  // The shared OnRamPay wallet backstops the per-provider buttons.
  const sharedOnramp = readConfig(byKey.get('onramppay') ?? null, 'onramppay');
  const sharedOnrampWallet = String(sharedOnramp.wallet ?? '');
  // The live provider list describes our own connection, so it says nothing
  // about a store that points its on-ramp somewhere else.
  const ownHost = String(sharedOnramp.apiDomain ?? '').trim();
  const usesOurOnramp = !ownHost || ownHost === ONRAMP_API_HOST;

  for (const def of METHOD_DEFINITIONS) {
    const row = byKey.get(def.key) ?? null;
    if (!row?.enabled) continue;
    if (!canUseMethod(ent, def.key)) continue;

    const config = readConfig(row, def.key);
    if (!isLive(def.key, config, ctx, sharedOnrampWallet)) continue;
    if (usesOurOnramp && (def.key === 'onramppay' || def.key.startsWith('op_'))) {
      if (!onrampTagOffered(onrampButton(def.key)?.tag ?? '')) continue;
    }
    if (totalUsd < railFloorUsd(def)) continue;
    if (isBlockedCountry(config, country)) continue;

    out.push({
      key: def.key,
      label: row.label?.trim() || def.defaultLabel,
      description: row.description?.trim() || String(config.description ?? '') || def.defaultDescription,
      group: def.group,
      flow: def.flow,
      tone: def.tone,
      iconUrl: row.iconUrl ?? null,
      // WhatsApp led the plugin list because, where WhatsApp is the shop, it
      // converts better than any card form. Keep that nudge.
      recommended: def.key === 'whatsapp',
      manualSlot: null,
      requiresGiftCard: def.key === 'amazon_giftcard',
      minCents: Math.round(railFloorUsd(def) * 100),
      chat:
        def.key === 'whatsapp'
          ? {
              number: String(config.number ?? '').replace(/\D/g, ''),
              template: String(config.messageTemplate ?? '').trim() || DEFAULT_WHATSAPP_TEMPLATE,
              instructions: String(config.instructions ?? '').trim(),
            }
          : null,
      kycNotice:
        ctx.profile.kycNoticeEnabled && kycMethods.includes(def.key)
          ? ctx.profile.kycNoticeText ?? null
          : null,
    });
  }

  // Merchant-defined rails (M-Pesa, PIX, Orange Money, a local POS).
  for (const manual of ctx.manualMethods) {
    if (!manual.enabled || !manual.name.trim()) continue;
    if (!canUseMethod(ent, `manual_${manual.slot}`)) continue;
    out.push({
      key: `manual_${manual.slot}`,
      label: manual.name.trim(),
      description: stripTags(manual.instructions ?? '').slice(0, 160),
      group: 'manual',
      flow: 'instructions',
      tone: '#00d632',
      iconUrl: manual.iconUrl ?? null,
      recommended: false,
      manualSlot: manual.slot,
      requiresGiftCard: manual.requiresGiftCard,
      minCents: 0,
      chat: null,
      kycNotice: null,
    });
  }

  // Recommended first, then by the merchant ordering, then group.
  const order = new Map(ctx.methods.map((m) => [m.key, m.sortOrder]));
  return out.sort((a, b) => {
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    const ao = order.get(a.key) ?? 500;
    const bo = order.get(b.key) ?? 500;
    if (ao !== bo) return ao - bo;
    return a.label.localeCompare(b.label);
  });
}

/**
 * Configured is not the same as live. A rail with a toggle on but no wallet
 * would send a buyer to a dead end, which is worse than not offering it.
 */
function isLive(
  key: string,
  config: MethodConfig,
  ctx: MerchantContext,
  sharedOnrampWallet: string,
): boolean {
  const def = methodDefinition(key);
  if (!def) return false;

  // Direct crypto needs at least one wallet row, not a config field.
  if (key === 'crypto') return ctx.wallets.length > 0;

  // Promoted OnRamPay buttons may borrow the shared wallet.
  if (key.startsWith('op_')) {
    return String(config.wallet ?? '').trim() !== '' || sharedOnrampWallet.trim() !== '';
  }

  return def.isReady(config) && !isTestMode(key, config);
}

function isBlockedCountry(config: MethodConfig, country: string): boolean {
  if (!country) return false;
  const blocked = String(config.blockedCountries ?? '')
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  return blocked.includes(country);
}

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string');
}

export function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Rails the merchant has touched but that are not live yet, for the dashboard. */
export function incompleteMethods(ctx: MerchantContext): { key: string; label: string; hint: string; testMode: boolean }[] {
  const sharedOnrampWallet = String(readConfig(
    ctx.methods.find((m) => m.key === 'onramppay') ?? null,
    'onramppay',
  ).wallet ?? '');

  return ctx.methods
    .filter((row) => row.enabled)
    .map((row) => {
      const def = methodDefinition(row.key);
      if (!def) return null;
      const config = readConfig(row, row.key);
      if (isLive(row.key, config, ctx, sharedOnrampWallet)) return null;
      return {
        key: row.key,
        label: row.label?.trim() || def.defaultLabel,
        hint: isTestMode(row.key, config) ? TEST_MODE_HINT[row.key] : def.setupHint,
        testMode: isTestMode(row.key, config),
      };
    })
    .filter((v): v is { key: string; label: string; hint: string; testMode: boolean } => v !== null);
}

/**
 * The lowest order this rail can actually take.
 *
 * For most rails that is the figure in the registry. The on-ramp rails are
 * different: the real floor belongs to the provider behind the button, it
 * changes without notice, and the registry's copy had drifted in both
 * directions. The aggregate button was gated at $30 while live floors start
 * at $2, hiding it from orders several providers would have taken; the
 * promoted buttons were gated at $1 while Binance needs $20, offering buyers
 * a rail that could only fail once they had chosen it.
 *
 * So on-ramp rails are gated on live data, and the registry figure is kept
 * only for when that data cannot be read.
 */
function railFloorUsd(def: MethodDefinition): number {
  if (def.group !== 'onramp' || def.key === 'alchemypay') return def.minUsd;

  // A provider button is locked to one provider; the shared button is not.
  const floor = onrampFloorUsd(onrampButton(def.key)?.tag);
  return floor ?? def.minUsd;
}
