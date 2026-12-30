'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/components/action-form';
import { decidePlanOrder, setMerchantPlan, setMerchantSuspended, type PlanDecision } from '@/lib/merchants';
import { setPaused } from '@/lib/orbit/pause';
import { requirePlatformAdmin } from '@/lib/platform';

export async function pauseNetworkAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const pause = form.get('pause') === '1';
  const reason = String(form.get('reason') ?? '').trim();
  if (pause && !reason) return { error: 'Say why, for whoever looks at this next.' };
  const changed = await setPaused(String(form.get('network') ?? ''), pause, user.id, reason);
  revalidatePath('/platform/crypto');
  return changed ? { message: pause ? 'Paused.' : 'Resumed.' } : { error: 'Nothing changed. Reload the page.' };
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim().slice(0, 500);

const DECIDED: Record<PlanDecision, string> = {
  approve: 'Approved. The plan is on.',
  cancel: 'Order cancelled.',
  refund: 'Marked as refunded. Send the money back yourself; this screen cannot.',
};

export async function decidePlanOrderAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const decision = text(form, 'decision') as PlanDecision;
  if (!Object.hasOwn(DECIDED, decision)) return { error: 'Choose what to do.' };
  const result = await decidePlanOrder(text(form, 'id'), decision, user.email, text(form, 'note'));
  revalidatePath('/platform', 'layout');
  return result.ok ? { message: DECIDED[decision] } : { error: result.error };
}

export async function setMerchantPlanAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const tier = text(form, 'tier');
  if (tier !== 'FREE' && tier !== 'STARTER' && tier !== 'PROFESSIONAL' && tier !== 'AGENCY') return { error: 'Pick a plan.' };
  const until = text(form, 'until');
  const result = await setMerchantPlan(text(form, 'id'), tier, until ? new Date(`${until}T23:59:59Z`) : null, user.email, text(form, 'reason'));
  revalidatePath('/platform', 'layout');
  return result.ok ? { message: tier === 'FREE' ? 'Plan ended. Checkouts now show as a preview.' : 'Plan saved.' } : { error: result.error };
}

export async function setMerchantSuspendedAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const suspend = form.get('suspend') === '1';
  const result = await setMerchantSuspended(text(form, 'id'), suspend, user.email, text(form, 'reason'));
  revalidatePath('/platform', 'layout');
  return result.ok ? { message: suspend ? 'Suspended. The store takes no payments.' : 'Restored.' } : { error: result.error };
}
