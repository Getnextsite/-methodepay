'use server';

import { revalidatePath } from 'next/cache';
import { requireTenant, assertRole, ForbiddenError } from '@/lib/tenancy';
import { retryNow } from '@/lib/notifications/outbox';
import { connectTelegramApprovals, disconnectTelegramApprovals } from '@/lib/notifications/telegram-bot';
import type { ActionState } from '@/components/action-form';

async function admin() {
  const tenant = await requireTenant();
  assertRole(tenant, 'ADMIN');
  return tenant;
}

export async function connectApprovalsAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const { account } = await admin();
    const result = await connectTelegramApprovals(account.id);
    revalidatePath('/dashboard/notifications');
    return result.ok
      ? { message: 'Turned on. Approve and Reject buttons now appear under each reported payment.' }
      : { error: result.error };
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
}

export async function disconnectApprovalsAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const { account } = await admin();
    await disconnectTelegramApprovals(account.id);
    revalidatePath('/dashboard/notifications');
    return { message: 'Turned off. Buttons already sent will refuse taps.' };
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
}

export async function retryNotificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { account } = await admin();
    const result = await retryNow(String(formData.get('id') ?? ''), account.id);
    revalidatePath('/dashboard/notifications/log');
    if (result === 'sent') return { message: 'Sent.' };
    if (result === 'gone') return { error: 'That message can no longer be resent.' };
    return { error: result === 'retrying' ? 'Still failing. It will be retried.' : 'Failed again. See the error.' };
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
}
