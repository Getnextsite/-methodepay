'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireTenant, assertRole, ForbiddenError } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { SUPPORTED_CURRENCIES, toCents } from '@/lib/money';
import { createPaymentLink, safeBackUrl } from '@/lib/payment-links';
import { loadMerchantContext } from '@/lib/gateway/context';
import type { ActionState } from '@/components/action-form';

const schema = z.object({
  title: z.string().trim().min(1, 'Give the payment a title the customer will recognise.').max(120),
  amount: z.string().trim().min(1, 'Enter an amount.'),
  currency: z.enum(SUPPORTED_CURRENCIES),
  description: z.string().trim().max(1000).optional(),
  customerName: z.string().trim().max(190).optional(),
  customerEmail: z.union([z.literal(''), z.string().trim().email('That customer email does not look right.').max(190)]).optional(),
  externalId: z.string().trim().max(120).optional(),
  backUrl: z.string().trim().max(500).optional(),
  expires: z.string().trim().optional(),
  metadata: z.string().trim().max(4000).optional(),
  maxUses: z
    .string()
    .trim()
    .regex(/^([1-9]\d{0,5})?$/, 'The payment limit must be a whole number from 1 to 999999.')
    .optional(),
});

export async function createLinkAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let id: string;
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');
    const parsed = schema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the form.' };
    const v = parsed.data;

    const amountCents = toCents(v.amount, v.currency);
    if (!Number.isFinite(amountCents) || amountCents <= 0) return { error: 'The amount must be more than zero.' };
    if (amountCents > 100_000_000) return { error: 'That amount is too large for a payment link.' };

    let backUrl: string | null = null;
    if (v.backUrl) {
      backUrl = safeBackUrl(v.backUrl);
      if (!backUrl) return { error: 'The return URL must be a public https:// address.' };
    }

    let expiresAt: Date | null = null;
    if (v.expires) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.expires)) return { error: 'Pick a valid expiry date.' };
      // The link stays payable until the end of that day, UTC.
      expiresAt = new Date(`${v.expires}T23:59:59.999Z`);
      if (expiresAt <= new Date()) return { error: 'The expiry date must be in the future.' };
    }

    let metadata: Record<string, unknown> = {};
    if (v.metadata) {
      try {
        const value = JSON.parse(v.metadata);
        if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Metadata must be a JSON object, like {"invoice": "INV-42"}.' };
        metadata = value;
      } catch {
        return { error: 'Metadata is not valid JSON.' };
      }
    }

    // Only rails the store actually has switched on can be restricted to.
    const ctx = await loadMerchantContext(tenant.account.id);
    const enabled = new Set(ctx.methods.filter((m) => m.enabled).map((m) => m.key));
    const methods = formData.getAll('methods').map(String).filter((k) => enabled.has(k));

    const link = await createPaymentLink(tenant.account.id, {
      title: v.title,
      description: v.description || null,
      amountCents,
      currency: v.currency,
      methods,
      customerName: v.customerName || null,
      customerEmail: v.customerEmail ? v.customerEmail.toLowerCase() : null,
      externalId: v.externalId || null,
      metadata: metadata as object,
      backUrl,
      singleUse: formData.get('singleUse') === 'on',
      maxUses: v.maxUses ? Number(v.maxUses) : null,
      expiresAt,
    });
    id = link.id;
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
  revalidatePath('/dashboard/links');
  redirect(`/dashboard/links/${id}?created=1`);
}

export async function restoreLinkAction(formData: FormData): Promise<void> {
  const tenant = await requireTenant();
  assertRole(tenant, 'ADMIN');
  const id = String(formData.get('id') ?? '');
  const link = await prisma.paymentLink.findFirst({ where: { id, accountId: tenant.account.id } });
  if (!link) return;
  await prisma.$transaction([
    prisma.paymentLink.update({ where: { id: link.id }, data: { archivedAt: null } }),
    prisma.product.update({ where: { id: link.productId }, data: { active: true } }),
  ]);
  revalidatePath('/dashboard/links');
  revalidatePath(`/dashboard/links/${link.id}`);
}

export async function archiveLinkAction(formData: FormData): Promise<void> {
  const tenant = await requireTenant();
  assertRole(tenant, 'ADMIN');
  const id = String(formData.get('id') ?? '');
  const link = await prisma.paymentLink.findFirst({ where: { id, accountId: tenant.account.id } });
  if (!link) return;
  await prisma.$transaction([
    prisma.paymentLink.update({ where: { id: link.id }, data: { archivedAt: new Date() } }),
    prisma.product.update({ where: { id: link.productId }, data: { active: false } }),
  ]);
  revalidatePath('/dashboard/links');
  revalidatePath(`/dashboard/links/${link.id}`);
}
