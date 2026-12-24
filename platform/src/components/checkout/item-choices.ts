import type { Product, ProductVariant } from '@prisma/client';
import { quantityLimit, unitPrice, unitsLeft } from '@/lib/items';

/** What the form needs to let a buyer choose. Counts are capped: a competitor should not read stock levels here. */
const shown = (left: number) => (left > 5 ? null : left);

export type ItemChoices = {
  variantLabel: string;
  variants: { id: string; name: string; priceCents: number; left: number | null }[];
  maxQuantity: number;
  /** Units of the product itself when 5 or fewer; null = plenty, or not counted. */
  left: number | null;
};

export function itemChoices(product: Product, variants: ProductVariant[]): ItemChoices {
  return {
    variantLabel: product.variantLabel || 'Option',
    variants: variants.map((v) => ({ id: v.id, name: v.name, priceCents: unitPrice(product, v), left: shown(unitsLeft(product, v)) })),
    maxQuantity: quantityLimit(product),
    left: variants.length ? null : shown(unitsLeft(product)),
  };
}
