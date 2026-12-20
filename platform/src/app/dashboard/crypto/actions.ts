'use server';

import { revalidatePath } from 'next/cache';
import { ForbiddenError, assertRole, requireTenant, type Tenant } from '@/lib/tenancy';
import { dismissPayment } from '@/lib/orbit/engine';
import { assignPayment } from '@/lib/orbit/payments';
import type { ActionState } from '@/components/action-form';

async function run(work: (tenant: Tenant) => Promise<ActionState>): Promise<ActionState> {
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');
    const result = await work(tenant);
    revalidatePath('/dashboard/crypto');
    return result;
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '');

export async function assignPaymentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const { error, ref } = await assignPayment(tenant.account.id, text(form, 'id'), text(form, 'orderId'), tenant.user.email);
    return error ? { error } : { message: `Order ${ref} is paid.` };
  });
}

export async function dismissPaymentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const done = await dismissPayment(tenant.account.id, text(form, 'kind'), text(form, 'id'));
    return done ? { message: 'Removed from this list.' } : { error: 'That payment is no longer in the list.' };
  });
}
