import 'server-only';
import type { CheckoutDesign, CheckoutProfile, Product } from '@prisma/client';
import { decryptSecret, encryptSecret } from './crypto';
import { METHOD_DEFINITIONS } from './gateway/registry';

/**
 * The link a visitor makes on the website before having a store. It shows the
 * real checkout with the methods they picked, takes no payment, and closes
 * after DEMO_SECONDS. Nothing is stored: the details travel in the address,
 * sealed, so nobody can change them or make the link last longer.
 */
export const DEMO_SECONDS = 45;

export type DemoLink = { title: string; amountCents: number; currency: string; methods: string[]; design: CheckoutDesign; fields: string[] };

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
  if (!/^[A-Za-z0-9_-]{40,4000}$/.test(token)) return null;
  try {
    const v = JSON.parse(decryptSecret(Buffer.from(token, 'base64url').toString()));
    if (v?.demo !== 1 || typeof v.endsAt !== 'number') return null;
    return {
      link: { title: v.title, amountCents: v.amountCents, currency: v.currency, methods: v.methods, design: v.design ?? 'CLASSIC', fields: v.fields ?? [] },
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
  colorPrimary: '#00ffa3',
  colorBgStart: '#0a0e1a',
  colorBgEnd: '#1a1030',
  colorText: '#ffffff',
  colorCardBg: '#10131c',
  fontFamily: 'Inter',
  layoutWidth: 1080,
  cardRadius: 16,
  baseFontSize: 16,
  customCss: null,
  checkoutTitle: null,
  checkoutSubtitle: null,
  privacyPolicyUrl: null,
  termsUrl: null,
  showTrustBadges: false,
  trustBadges: [],
  guaranteeText: null,
  testimonials: [],
  fieldVisibility: Object.fromEntries(link.fields.map((f) => [f, 'required'])),
  customFields: [],
}) as unknown as CheckoutProfile;

export function demoProduct(link: DemoLink): Product {
  return {
    id: 'demo',
    name: link.title,
    description: null,
    imageUrl: null,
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
