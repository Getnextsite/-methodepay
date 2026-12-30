import 'server-only';
import type { CheckoutProfile, Product } from '@prisma/client';
import { decryptSecret, encryptSecret } from './crypto';
import { METHOD_DEFINITIONS } from './gateway/registry';
import { DEMO_PHOTO, asHtml, lookOf, visibilityOf, type LinkDraft } from './link-draft';

/**
 * The link a visitor makes on the website before having a store. It shows the
 * real checkout with the methods they picked, takes no payment, and closes
 * after DEMO_SECONDS. Nothing is stored: the details travel in the address,
 * sealed, so nobody can change them or make the link last longer.
 */
export const DEMO_SECONDS = 45;

/** What the demo page needs, and nothing else: no payout, alert or photo. */
const SHOWN = ['title', 'amountCents', 'currency', 'methods', 'design', 'fields', 'optional', 'questions', 'description', 'theme', 'accent', 'heading', 'photo'] as const;
export type DemoLink = Pick<LinkDraft, (typeof SHOWN)[number]>;
export const demoOf = (draft: LinkDraft): DemoLink => Object.fromEntries(SHOWN.map((k) => [k, draft[k]])) as DemoLink;

/** Browsers and hosts refuse much longer addresses. */
export const DEMO_TOKEN_MAX = 10_000;

const KEYS = METHOD_DEFINITIONS.map((d) => d.key as string);

/** The methods that exist, in our order; empty means all of them. */
export function knownMethods(picked: string[]): string[] {
  const found = KEYS.filter((k) => picked.includes(k));
  return found.length === KEYS.length ? [] : found;
}

export function sealDemo(link: DemoLink, now = Date.now()): { token: string; endsAt: number } {
  const endsAt = now + DEMO_SECONDS * 1000;
  const sealed = encryptSecret(JSON.stringify({ demo: 1, ...link, endsAt }));
  return { token: Buffer.from(sealed).toString('base64url'), endsAt };
}

/** Null when it was not made by us. `msLeft` is 0 once it has closed. */
export function openDemo(token: string, now = Date.now()): { link: DemoLink; msLeft: number } | null {
  if (!/^[A-Za-z0-9_-]+$/.test(token) || token.length > DEMO_TOKEN_MAX) return null;
  try {
    const v = JSON.parse(decryptSecret(Buffer.from(token, 'base64url').toString()));
    if (v?.demo !== 1 || typeof v.endsAt !== 'number') return null;
    return {
      link: Object.fromEntries(SHOWN.map((k) => [k, v[k]])) as DemoLink,
      msLeft: Math.max(0, v.endsAt - now),
    };
  } catch {
    return null;
  }
}

/** The look a new store starts with, in the design the visitor picked. */
export const demoProfile = (link: DemoLink) => ({
  design: link.design,
  logoUrl: null,
  logoMaxHeight: 36,
  ...lookOf(link),
  fontFamily: 'Inter',
  layoutWidth: 1080,
  cardRadius: 16,
  baseFontSize: 16,
  customCss: null,
  checkoutSubtitle: null,
  privacyPolicyUrl: null,
  termsUrl: null,
  showTrustBadges: false,
  trustBadges: [],
  guaranteeText: null,
  testimonials: [],
  fieldVisibility: visibilityOf(link),
  customFields: link.questions,
}) as unknown as CheckoutProfile;

export function demoProduct(link: DemoLink): Product {
  return {
    id: 'demo',
    name: link.title,
    description: link.description ? asHtml(link.description) : null,
    imageUrl: link.photo ? DEMO_PHOTO : null,
    priceCents: link.amountCents,
    currency: link.currency,
    type: 'DIGITAL',
    linkOnly: true,
    durationDays: 0,
    requiresShipping: false,
    deliveryFileUrl: null,
    manageStock: false,
  } as unknown as Product;
}
