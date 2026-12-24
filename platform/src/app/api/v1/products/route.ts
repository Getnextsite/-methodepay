import { z } from 'zod';
import { prisma } from '@/lib/db';
import { apiError, authenticateApiRequest, hasScope } from '@/lib/api-keys';
import { entitlementsFor, withinProductLimit } from '@/lib/entitlements';
import { encryptSecret } from '@/lib/crypto';
import { sanitizeCurrency, toCents } from '@/lib/money';
import { MAX_QUANTITY, parseVariants, unitPrice } from '@/lib/items';
import { saveVariants } from '@/lib/variants';
import { productLinks } from '@/lib/domains/origin';

export const dynamic = 'force-dynamic';

function serialize(product: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  priceCents: number;
  currency: string;
  active: boolean;
  type: string;
  durationDays: number;
  stock: number;
  manageStock: boolean;
  imageUrl: string | null;
  createdAt: Date;
  maxQuantity: number;
  variantLabel: string | null;
  variants: { id: string; name: string; priceCents: number | null; stock: number; active: boolean }[];
}, linkTo: (slug: string) => string) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    price: product.priceCents,
    currency: product.currency,
    active: product.active,
    type: product.type,
    duration_days: product.durationDays,
    stock: product.manageStock ? product.stock : null,
    max_quantity: product.maxQuantity,
    variant_label: product.variantLabel,
    variants: product.variants.map((v) => ({ id: v.id, name: v.name, price: unitPrice(product, v), stock: product.manageStock ? v.stock : null, active: v.active })),
    image_url: product.imageUrl,
    checkout_url: linkTo(product.slug),
    created_at: product.createdAt.toISOString(),
  };
}

export async function GET(request: Request) {
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');

  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50));
  const activeParam = url.searchParams.get('active');

  const products = await prisma.product.findMany({
    where: {
      accountId: caller.accountId,
      linkOnly: false,
      ...(activeParam === 'true' ? { active: true } : activeParam === 'false' ? { active: false } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { variants: { orderBy: { position: 'asc' } } },
  });

  const linkTo = await productLinks(caller.account);
  return Response.json({
    data: products.map((p) => serialize(p, linkTo)),
    has_more: products.length === limit,
  });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(190),
  price: z.union([z.string(), z.number()]),
  currency: z.string().trim().optional(),
  description: z.string().max(20_000).optional(),
  image_url: z.string().url().max(500).optional(),
  slug: z.string().trim().max(190).optional(),
  active: z.boolean().optional(),
  type: z.enum(['DIGITAL', 'PHYSICAL']).optional(),
  duration_days: z.number().int().min(0).max(36_500).optional(),
  delivery_file_url: z.string().url().max(500).optional(),
  delivery_access_code: z.string().max(20_000).optional(),
  stock: z.number().int().min(0).optional(),
  max_quantity: z.number().int().min(1).max(MAX_QUANTITY).optional(),
  variant_label: z.string().trim().max(40).optional(),
  variants: z
    .array(z.object({ name: z.string(), price: z.union([z.string(), z.number()]).optional(), stock: z.number().int().min(0).optional(), active: z.boolean().optional() }))
    .optional(),
});

export async function POST(request: Request) {
  const caller = await authenticateApiRequest(request);
  if (!caller) return apiError('Invalid or missing API key.', 401, 'unauthorized');
  if (!hasScope(caller, 'write')) return apiError('This key is read-only.', 403, 'forbidden');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Malformed JSON body.');
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      422,
      'validation_failed',
    );
  }
  const input = parsed.data;

  const ent = entitlementsFor(caller.account);
  const count = await prisma.product.count({ where: { accountId: caller.accountId, linkOnly: false } });
  if (!withinProductLimit(ent, count)) {
    return apiError(
      `The ${ent.label} plan covers ${ent.products} products.`,
      402,
      'plan_limit_reached',
    );
  }

  const currency = sanitizeCurrency(input.currency ?? 'USD');
  const variants = parseVariants(input.variants, currency);
  if (variants.error !== undefined) return apiError(`variants: ${variants.error}`, 422, 'validation_failed');
  const manageStock = input.stock !== undefined || Boolean(input.variants?.some((v) => v.stock !== undefined));
  const baseSlug =
    (input.slug ?? input.name)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 180) || 'product';

  let slug = baseSlug;
  let n = 2;
  while (
    await prisma.product.findUnique({
      where: { accountId_slug: { accountId: caller.accountId, slug } },
      select: { id: true },
    })
  ) {
    slug = `${baseSlug}-${n}`;
    n += 1;
  }

  const product = await prisma.$transaction(async (tx) => {
    const { id } = await tx.product.create({
      data: {
        accountId: caller.accountId,
        name: input.name,
        slug,
        description: input.description ?? null,
        priceCents: toCents(input.price, currency),
        currency,
        imageUrl: input.image_url ?? null,
        active: input.active ?? true,
        type: input.type ?? 'DIGITAL',
        requiresShipping: (input.type ?? 'DIGITAL') === 'PHYSICAL',
        durationDays: input.duration_days ?? 0,
        deliveryFileUrl: input.delivery_file_url ?? null,
        deliveryAccessCodeEnc: input.delivery_access_code
          ? encryptSecret(input.delivery_access_code)
          : null,
        manageStock,
        stock: input.stock ?? 0,
        maxQuantity: input.max_quantity ?? 1,
        variantLabel: input.variant_label || null,
      },
    });
    await saveVariants(tx, id, variants.rows, manageStock);
    return tx.product.findUniqueOrThrow({ where: { id }, include: { variants: { orderBy: { position: 'asc' } } } });
  });

  return Response.json({ data: serialize(product, await productLinks(caller.account)) }, { status: 201 });
}
