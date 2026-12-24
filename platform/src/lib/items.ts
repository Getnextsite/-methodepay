import type { Product, ProductVariant } from '@prisma/client';
import { toCents } from './money';

/** What a buyer orders: a product, one of its options, and how many. Pure. */

export const MAX_VARIANTS = 50;
export const MAX_QUANTITY = 1000;
/** Amounts are 32-bit in the database. */
const MAX_AMOUNT = 2_000_000_000;

type Priced = Pick<Product, 'priceCents'>;
type Stocked = Pick<Product, 'manageStock' | 'stock'>;
type VariantLike = Pick<ProductVariant, 'id' | 'name' | 'priceCents' | 'stock' | 'active'>;

export const unitPrice = (product: Priced, variant?: Pick<ProductVariant, 'priceCents'> | null) => variant?.priceCents ?? product.priceCents;

/** Two of a 30-day subscription could mean two people or two months, so those are sold one at a time. */
export const quantityLimit = (p: Pick<Product, 'maxQuantity' | 'durationDays' | 'linkOnly'>) =>
  p.durationDays > 0 || p.linkOnly ? 1 : Math.min(MAX_QUANTITY, Math.max(1, p.maxQuantity));

export const unitsLeft = (product: Stocked, variant?: Pick<ProductVariant, 'stock'> | null) =>
  product.manageStock ? Math.max(0, variant ? variant.stock : product.stock) : Infinity;

export type Chosen<V> = { ok: true; variant: V | null; quantity: number; unitCents: number; subtotalCents: number } | { ok: false; status: 400 | 409; error: string };

/** The only place a posted option and quantity become an amount. */
export function chooseItem<V extends VariantLike>(
  product: Pick<Product, 'priceCents' | 'manageStock' | 'stock' | 'maxQuantity' | 'durationDays' | 'linkOnly' | 'variantLabel'>,
  variants: V[],
  asked: { variantId?: string | null; quantity?: number | null },
): Chosen<V> {
  const label = (product.variantLabel || 'option').toLowerCase();
  const open = variants.filter((v) => v.active);
  const variant = open.find((v) => v.id === asked.variantId) ?? null;
  if (variants.length > 0 && !variant) {
    return asked.variantId
      ? { ok: false, status: 409, error: `That ${label} is no longer available. Refresh the page and choose another.` }
      : { ok: false, status: 400, error: `Choose a ${label} first.`.replace(/^Choose a (?=[aeiou])/, 'Choose an ') };
  }
  const quantity = asked.quantity ?? 1;
  const limit = quantityLimit(product);
  if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, status: 400, error: 'Choose how many you want.' };
  if (quantity > limit) return { ok: false, status: 400, error: limit === 1 ? 'You can order one at a time.' : `You can order up to ${limit} at a time.` };
  const left = unitsLeft(product, variant);
  if (left < quantity) return { ok: false, status: 409, error: left ? `Only ${left} left. Lower the quantity to continue.` : `${variant ? `${variant.name} is` : 'That product is'} out of stock.` };
  const unitCents = unitPrice(product, variant);
  if (unitCents * quantity > MAX_AMOUNT) return { ok: false, status: 400, error: 'That order is too large. Lower the quantity to continue.' };
  return { ok: true, variant, quantity, unitCents, subtotalCents: unitCents * quantity };
}

/** Lowest and highest price a buyer can end up with, for "From" prices and payment method limits. */
export function priceRange(product: Priced & Pick<Product, 'maxQuantity' | 'durationDays' | 'linkOnly'>, variants: Pick<ProductVariant, 'priceCents' | 'active'>[]) {
  const units = variants.filter((v) => v.active).map((v) => unitPrice(product, v));
  const from = units.length ? Math.min(...units) : product.priceCents;
  const top = units.length ? Math.max(...units) : product.priceCents;
  return { from, varies: from !== top, highest: Math.min(MAX_AMOUNT, top * quantityLimit(product)) };
}

/** Percent of the products, or a fixed amount once for the whole order. */
export function discountOn(subtotalCents: number, coupon: { percent: number } | { fixedCents: number }): number {
  return 'percent' in coupon ? Math.round((subtotalCents * Math.min(100, Math.max(0, coupon.percent))) / 100) : Math.min(subtotalCents, coupon.fixedCents);
}

// ---------------------------------------------------------------- on the order

/** Kept on the order itself, so a later edit of the product never rewrites a receipt. */
export type OrderItem = { quantity: number; unitCents: number; variant: { id: string; name: string } | null };

export function orderItemOf(meta: unknown): OrderItem | null {
  const raw = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as { item?: Partial<OrderItem> }).item : null;
  if (!raw || typeof raw !== 'object') return null;
  const quantity = Number(raw.quantity);
  const v = raw.variant;
  return {
    quantity: Number.isInteger(quantity) && quantity > 0 ? quantity : 1,
    unitCents: Number(raw.unitCents) || 0,
    variant: v && typeof v.id === 'string' && typeof v.name === 'string' ? { id: v.id, name: v.name } : null,
  };
}

export const itemName = (product: string, variant?: string | null, quantity = 1) => `${product}${variant ? ` (${variant})` : ''}${quantity > 1 ? ` × ${quantity}` : ''}`;

/** "T-shirt (Large) × 2", or just the product's name. */
export function orderedName(order: { meta: unknown }, product: string): string {
  const item = orderItemOf(order.meta);
  return item ? itemName(product, item.variant?.name, item.quantity) : product;
}

// ---------------------------------------------------------------- in the editor

export type VariantInput = { id: string | null; name: string; priceCents: number | null; stock: number; active: boolean };

/** Reads the rows of the product editor or the API. An empty price means the product's own price. */
export function parseVariants(raw: unknown, currency: string): { rows: VariantInput[]; error?: undefined } | { rows?: undefined; error: string } {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = raw.trim() ? JSON.parse(raw) : [];
    } catch {
      return { error: 'The options could not be read. Reload the page and try again.' };
    }
  }
  if (list === undefined || list === null) list = [];
  if (!Array.isArray(list)) return { error: 'The options could not be read. Reload the page and try again.' };
  if (list.length > MAX_VARIANTS) return { error: `A product can have up to ${MAX_VARIANTS} options.` };
  const rows: VariantInput[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const name = String(o.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name) return { error: 'Every option needs a name.' };
    if (name.length > 60) return { error: `"${name.slice(0, 30)}…" is too long. Use up to 60 characters.` };
    if (seen.has(name.toLowerCase())) return { error: `There are two options called "${name}".` };
    seen.add(name.toLowerCase());
    const price = String(o.price ?? '').trim();
    if (price && !/^\d+([.,]\d{1,2})?$/.test(price)) return { error: `The price of "${name}" should be a number, such as 49.00.` };
    const priceCents = price ? toCents(price, currency) : null;
    if (priceCents !== null && priceCents > MAX_AMOUNT) return { error: `The price of "${name}" is too high.` };
    const stock = Number(o.stock ?? 0);
    rows.push({
      id: typeof o.id === 'string' && o.id ? o.id : null,
      name,
      priceCents,
      stock: Number.isFinite(stock) ? Math.min(1_000_000, Math.max(0, Math.floor(stock))) : 0,
      active: o.active !== false,
    });
  }
  if (rows.length && !rows.some((r) => r.active)) return { error: 'Keep at least one option on sale, or remove them all.' };
  return { rows };
}
