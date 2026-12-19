import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { checkCheckoutCode, sendCheckoutCode } from '@/lib/checkout-code';
import { fraudSettings, requestOrigin } from '@/lib/fraud/assess';

export const dynamic = 'force-dynamic';

const schema = z.object({
  productId: z.string().min(1).max(64),
  email: z.string().trim().email().max(190),
  code: z.string().trim().regex(/^\d{6}$/).optional(),
});

/**
 * Email codes for checkouts that need one. Without `code` it sends one; with
 * `code` it checks it and returns the token /api/checkout asks for.
 */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const code = parsed.error.issues.some((i) => i.path[0] === 'code');
    return NextResponse.json({ error: code ? 'Enter the 6 digits from the email.' : 'Enter a valid email address.' }, { status: 400 });
  }
  const { productId, email, code } = parsed.data;
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { accountId: true, active: true, account: { select: { suspendedAt: true } } },
  });
  // Only stores that use codes can make this server send email to a typed-in address.
  if (!product?.active || product.account.suspendedAt || !(await fraudSettings(product.accountId)).verifyEmail) {
    return NextResponse.json({ error: 'That product is no longer available.' }, { status: 404 });
  }

  const result = code
    ? await checkCheckoutCode(product.accountId, email, code)
    : await sendCheckoutCode(product.accountId, email, requestOrigin(request).ip);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
