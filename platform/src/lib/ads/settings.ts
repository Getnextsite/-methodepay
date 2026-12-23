/**
 * A store's own ad accounts: Meta (Facebook and Instagram), TikTok, Google.
 * Only ids are kept, and only in the exact shape each network uses, so nothing
 * typed here can become code on a page.
 */
export type AdSettings = {
  metaId: string;
  tiktokId: string;
  gaId: string;
  /** Google Ads conversion, "AW-123456789/AbC-D_efG". */
  googleAds: string;
  askConsent: boolean;
};

type IdKey = 'metaId' | 'tiktokId' | 'gaId' | 'googleAds';

const SHAPES: Record<IdKey, { shape: RegExp; error: string }> = {
  metaId: { shape: /^\d{8,20}$/, error: 'The Meta pixel ID is numbers only, like 1234567890123456.' },
  tiktokId: { shape: /^[A-Z0-9]{15,30}$/, error: 'The TikTok pixel ID is about 20 capital letters and numbers, like C4ABCDEF1234567890GH.' },
  gaId: { shape: /^G-[A-Z0-9]{6,15}$/, error: 'The Google Analytics ID looks like G-ABC123DEF4.' },
  googleAds: { shape: /^AW-\d{6,15}\/[\w-]{5,60}$/, error: 'Google Ads needs the ID and the label together, like AW-123456789/AbC-D_efG12.' },
};
const KEYS = Object.keys(SHAPES) as IdKey[];

const tidy = (key: IdKey, value: unknown) => {
  const raw = typeof value === 'string' ? value.replace(/\s+/g, '') : '';
  return key === 'tiktokId' || key === 'gaId' ? raw.toUpperCase() : raw;
};

/** What is stored. Anything that is not a valid id reads as empty. */
export function readAdSettings(raw: unknown): AdSettings {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const id = (key: IdKey) => {
    const value = tidy(key, r[key]);
    return SHAPES[key].shape.test(value) ? value : '';
  };
  return { metaId: id('metaId'), tiktokId: id('tiktokId'), gaId: id('gaId'), googleAds: id('googleAds'), askConsent: r.askConsent !== false };
}

/** What the merchant typed: the settings, or the first thing wrong with it. */
export function parseAdForm(form: Record<string, unknown>): { settings: AdSettings; error?: string } {
  const settings = readAdSettings(form);
  const wrong = KEYS.find((key) => tidy(key, form[key]) && !settings[key]);
  return wrong ? { settings, error: SHAPES[wrong].error } : { settings };
}

export const hasAds = (s: AdSettings) => KEYS.some((key) => s[key]);

export type AdEvent = {
  name: 'checkout' | 'order' | 'purchase';
  /** Same id for the same event, so a network counts it once. */
  id: string;
  value: number;
  currency: string;
  itemId: string;
  itemName: string;
};

/** A payment link's title is often a person's name or an invoice, so it stays here. */
export const adItem = (p: { id: string; name: string; linkOnly?: boolean }) => ({ itemId: p.id, itemName: p.linkOnly ? 'Payment link' : p.name });

/** The ad click ids and campaign tags a network needs. Nothing else in an address is passed on. */
const CLICK = /^(fbclid|ttclid|gclid|gbraid|wbraid|utm_(source|medium|campaign|term|content|id))$/;
export function clickParams(search: string): string {
  const out = new URLSearchParams();
  new URLSearchParams(search).forEach((value, key) => {
    if (CLICK.test(key) && value && value.length <= 500) out.set(key, value);
  });
  const text = out.toString();
  return text ? `?${text}` : '';
}
