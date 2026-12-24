import 'server-only';
import type { Prisma } from '@prisma/client';
import type { VariantInput } from './items';

/**
 * Makes a product's options match the rows given. Rows are matched by id,
 * then by name, so saving the same form twice never doubles them. A removed
 * option is deleted; old orders keep their own copy of its name and price.
 */
export async function saveVariants(tx: Prisma.TransactionClient, productId: string, rows: VariantInput[], manageStock: boolean): Promise<void> {
  const existing = await tx.productVariant.findMany({ where: { productId } });
  const kept = new Set<string>();
  const plan = rows.map((row, position) => {
    const match = existing.find((e) => e.id === row.id && !kept.has(e.id)) ?? existing.find((e) => e.name.toLowerCase() === row.name.toLowerCase() && !kept.has(e.id) && !rows.some((r) => r.id === e.id));
    if (match) kept.add(match.id);
    return { id: match?.id, data: { name: row.name, priceCents: row.priceCents, stock: row.stock, active: row.active, position } };
  });
  await tx.productVariant.deleteMany({ where: { productId, id: { notIn: [...kept] } } });
  for (const { id, data } of plan) {
    if (id) await tx.productVariant.update({ where: { id }, data });
    else await tx.productVariant.create({ data: { ...data, productId } });
  }
  // The product's own count is the sum, so lists, the API and "sold out" need no special case.
  if (rows.length && manageStock) {
    await tx.product.update({ where: { id: productId }, data: { stock: rows.filter((r) => r.active).reduce((n, r) => n + r.stock, 0) } });
  }
}
