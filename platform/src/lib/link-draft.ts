import { z } from 'zod';
import { addressProblem } from './crypto-catalog';
import { SUPPORTED_CURRENCIES, toCents } from './money';

/**
 * A payment link someone filled in on the website before they had a store.
 * It travels in the part of the address after "#", which browsers never send
 * to a server, and becomes a real link when the store is created.
 */
export const DRAFT_COINS = [
  { id: 'USDT-TRC20', coin: 'USDT', network: 'TRC20', label: 'USDT on Tron' },
  { id: 'USDC-Polygon', coin: 'USDC', network: 'Polygon', label: 'USDC on Polygon' },
  { id: 'BTC-Bitcoin', coin: 'BTC', network: 'Bitcoin', label: 'Bitcoin' },
] as const;

/** The questions a visitor can switch on; each is asked as required. */
export const DRAFT_FIELDS = ['phone', 'country', 'address1', 'company', 'note'] as const;
export const DRAFT_DESIGNS = ['CLASSIC', 'LITE', 'STOREFRONT', 'EXPRESS', 'HERO', 'TRUST'] as const;
/** Longest draft we read, as text. */
export const DRAFT_MAX = 2000;

const schema = z.object({
  title: z.string().trim().min(1, 'Say what the payment is for.').max(120),
  amount: z.string().trim().max(20),
  currency: z.enum(SUPPORTED_CURRENCIES),
  /** The methods the link shows; empty means all. */
  methods: z.array(z.string().regex(/^[a-z0-9_]{2,40}$/)).max(60).default([]),
  design: z.enum(DRAFT_DESIGNS).default('CLASSIC'),
  fields: z.array(z.enum(DRAFT_FIELDS)).max(20).default([]),
  // Set up on the website, applied when the store is created.
  coin: z.string().max(20).optional(),
  address: z.string().trim().max(190).default(''),
  whatsapp: z.string().trim().max(40).default(''),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Check the email for alerts.').max(190)]).default(''),
  telegram: z.string().trim().regex(/^(-?\d{4,20})?$/, 'The Telegram chat ID is a number, such as 123456789.').default(''),
  // The website's first version sent one method and where it pays.
  method: z.enum(['whatsapp', 'crypto', 'any']).default('any'),
  to: z.string().trim().max(190).default(''),
});

export type LinkDraft = {
  title: string;
  amountCents: number;
  currency: string;
  methods: string[];
  design: (typeof DRAFT_DESIGNS)[number];
  fields: string[];
  payout: { coin: string; network: string; label: string; address: string } | null;
  whatsapp: string | null;
  email: string | null;
  telegram: string | null;
};

export function readLinkDraft(raw: string): { draft: LinkDraft; error?: undefined } | { draft?: undefined; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { error: 'The payment link details could not be read. Remove them to continue.' };
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the payment link details.' };
  const v = parsed.data;
  const amountCents = /^\d+([.,]\d{1,2})?$/.test(v.amount) ? toCents(v.amount, v.currency) : 0;
  if (amountCents <= 0 || amountCents > 100_000_000) return { error: 'Enter an amount for the payment link, such as 49.00.' };

  let whatsapp: string | null = null;
  const typed = v.method === 'whatsapp' ? v.to : v.whatsapp;
  if (typed || v.method === 'whatsapp') {
    whatsapp = typed.replace(/\D/g, '').replace(/^00/, '');
    if (!/^[1-9]\d{7,14}$/.test(whatsapp)) return { error: 'Enter your WhatsApp number with the country code, such as +212 600 000 000.' };
  }

  let payout: LinkDraft['payout'] = null;
  const address = v.method === 'crypto' ? v.to : v.address;
  if (address || v.method === 'crypto') {
    const coin = DRAFT_COINS.find((c) => c.id === v.coin);
    if (!coin) return { error: 'Choose the coin you want to receive.' };
    const problem = address ? addressProblem(coin.coin, coin.network, address) : `Enter your ${coin.label} address.`;
    if (problem) return { error: problem };
    payout = { coin: coin.coin, network: coin.network, label: coin.label, address };
  }

  return {
    draft: {
      title: v.title, amountCents, currency: v.currency, methods: v.methods, design: v.design, fields: [...new Set(v.fields)],
      payout, whatsapp, email: v.email || null, telegram: v.telegram || null,
    },
  };
}
