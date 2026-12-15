'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireTenant, assertRole, ForbiddenError } from '@/lib/tenancy';
import { approve, ConfirmationError, reject, requestInformation, saveProfile } from '@/lib/confirmation/service';
import { CHANNELS, FIELD_TYPES, LIMITS } from '@/lib/confirmation/profile';
import type { ActionState } from '@/components/action-form';
import { methodKeyAllowed } from './method-key';

async function guard<T>(fn: (actor: string, accountId: string) => Promise<T>): Promise<ActionState | T> {
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');
    return await fn(tenant.user.email, tenant.account.id);
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof ConfirmationError) return { error: error.message };
    throw error;
  }
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export async function saveProfileAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const key = text(form, 'methodKey');
  if (!methodKeyAllowed(key)) return { error: 'That payment method does not take manual confirmations.' };

  const rows: { label: string; type: string; required: boolean; help: string; order: number; i: number }[] = [];
  for (let i = 0; i < LIMITS.fields; i++) {
    const requirement = text(form, `f${i}_req`);
    const type = text(form, `f${i}_type`);
    if (requirement === 'off' || !(FIELD_TYPES as readonly string[]).includes(type)) continue;
    rows.push({
      label: text(form, `f${i}_label`),
      type,
      required: requirement === 'required',
      help: text(form, `f${i}_help`),
      order: Number(text(form, `f${i}_order`)) || i + 1,
      i,
    });
  }
  rows.sort((a, b) => a.order - b.order || a.i - b.i);
  if (rows.some((r) => r.type === 'instructions' && !r.help)) {
    return { error: 'An instructions row needs its text in the help box.' };
  }

  const channels = Object.fromEntries(CHANNELS.map((c) => [c, text(form, `ch_${c}`)]));
  return guard(async (actor, accountId) => {
    const result = await saveProfile(
      accountId,
      key,
      {
        fields: rows.map(({ label, type, required, help }) => ({ label, type, required, help })),
        channels,
        upload: text(form, 'upload'),
        rule: text(form, 'rule'),
        instructions: text(form, 'instructions'),
        expiryHours: text(form, 'expiryHours'),
        messageTemplate: text(form, 'messageTemplate'),
      },
      actor,
    );
    revalidatePath(`/dashboard/confirmations/settings/${key}`);
    return {
      message: result.changed
        ? `Saved as version ${result.version}. New payments use it; payments already started keep their own version.`
        : 'Nothing changed.',
    };
  });
}

function decision(kind: 'approve' | 'reject' | 'info') {
  return async (_prev: ActionState, form: FormData): Promise<ActionState> => {
    const id = text(form, 'id');
    const note = text(form, 'note');
    const result = await guard(async (actor, accountId) => {
      if (kind === 'approve') await approve(id, accountId, actor, note);
      else if (kind === 'reject') await reject(id, accountId, actor, note);
      else await requestInformation(id, accountId, actor, note);
      return null;
    });
    if (result) return result;
    revalidatePath('/dashboard/confirmations');
    revalidatePath(`/dashboard/confirmations/${id}`);
    if (kind === 'approve') redirect(`/dashboard/confirmations/${id}?done=approved`);
    return { message: kind === 'reject' ? 'Rejected. The order is cancelled and the buyer was emailed.' : 'Sent. The buyer was emailed and can answer from their payment page.' };
  };
}

export const approveAction = decision('approve');
export const rejectAction = decision('reject');
export const requestInfoAction = decision('info');
