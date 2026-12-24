import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { validateCoupon } from '@/lib/coupons';
import { requestOrigin } from '@/lib/fraud/assess';
import { TOO_MANY, tooMany } from '@/lib/throttle';

export const dynamic = 'force-dynamic';

const schema = z.object({
  productId: z.string().min(1),
  code: z.string().trim().min(1).max(64),
});

/**
 * Check a coupon from the checkout page.
 *
 * The discount returned here is for display. It is recomputed server-side when
 * the order is created, so a tampered response changes what the buyer sees and
 * nothing about what they are charged.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ valid: false, reason: 'Malformed request.' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ valid: false, reason: 'Enter a coupon code.' }, { status: 400 });
  }

  if (await tooMany('coupon', requestOrigin(request).ip, 60, 10)) return NextResponse.json({ valid: false, reason: TOO_MANY }, { status: 429 });

  const product = await prisma.product.findUnique({
    where: { id: parsed.data.productId },
    select: { accountId: true, priceCents: true, active: true, linkOnly: true, variants: { select: { priceCents: true, active: true } } },
  });
  if (!product?.active) {
    return NextResponse.json({ valid: false, reason: 'That product is not available.' }, { status: 404 });
  }
  if (product.linkOnly) {
    return NextResponse.json({ valid: false, reason: 'Discount codes do not apply to payment links.' });
  }

  const result = await validateCoupon(product.accountId, parsed.data.code, Math.max(product.priceCents, ...product.variants.map((v) => v.priceCents ?? 0)));
  return NextResponse.json(
    result.valid
      ? { valid: true, discountCents: result.discountCents, rule: result.rule, label: result.label }
      : { valid: false, reason: result.reason },
  );
}
