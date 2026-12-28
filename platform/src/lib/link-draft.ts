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

const schema = z.object({
  title: z.string().trim().min(1, 'Say what the payment is for.').max(120),
  amount: z.string().trim().max(20),
  currency: z.enum(SUPPORTED_CURRENCIES),
  /** 'any': show every method, nowhere to pay chosen yet. */
  method: z.enum(['whatsapp', 'crypto', 'any']),
  /** The methods the link shows; empty means all. */
  methods: z.array(z.string().regex(/^[a-z0-9_]{2,40}$/)).max(60).default([]),
  coin: z.string().max(20).optional(),
  to: z.string().trim().max(190).default(''),
});

export type LinkDraft = {
  title: string;
  amountCents: number;
  currency: string;
  methods: string[];
  to: null | { method: 'whatsapp'; number: string } | { method: 'crypto'; coin: string; network: string; label: string; address: string };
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
  const base = { title: v.title, amountCents, currency: v.currency, methods: v.methods };

  if (v.method === 'any') return { draft: { ...base, to: null } };
  if (v.method === 'whatsapp') {
    const number = v.to.replace(/\D/g, '').replace(/^00/, '');
    if (!/^[1-9]\d{7,14}$/.test(number)) return { error: 'Enter your WhatsApp number with the country code, such as +212 600 000 000.' };
    return { draft: { ...base, to: { method: 'whatsapp', number } } };
  }
  const coin = DRAFT_COINS.find((c) => c.id === v.coin);
  if (!coin) return { error: 'Choose the coin you want to receive.' };
  const problem = v.to ? addressProblem(coin.coin, coin.network, v.to) : `Enter your ${coin.label} address.`;
  if (problem) return { error: problem };
  return { draft: { ...base, to: { method: 'crypto', coin: coin.coin, network: coin.network, label: coin.label, address: v.to } } };
}
