'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/components/action-form';
import { setPaused } from '@/lib/orbit/pause';
import { requirePlatformAdmin } from '@/lib/platform';

export async function pauseNetworkAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const pause = form.get('pause') === '1';
  const reason = String(form.get('reason') ?? '').trim();
  if (pause && !reason) return { error: 'Say why, for whoever looks at this next.' };
  const changed = await setPaused(String(form.get('network') ?? ''), pause, user.id, reason);
  revalidatePath('/platform');
  return changed ? { message: pause ? 'Paused.' : 'Resumed.' } : { error: 'Nothing changed. Reload the page.' };
}
