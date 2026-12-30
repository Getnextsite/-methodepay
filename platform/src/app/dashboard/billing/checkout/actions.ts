'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/action-form';
import { createPlanCheckout, orderPlanOnWhatsapp } from '@/lib/billing';
import { ForbiddenError, assertRole, requireTenant } from '@/lib/tenancy';
import { TOO_MANY, tooMany } from '@/lib/throttle';

const choice = z.object({ tier: z.enum(['STARTER', 'PROFESSIONAL', 'AGENCY']), interval: z.enum(['month', 'year']) });

/** Both ways to pay start here; `way` says which button was pressed. */
export async function payForPlanAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  let destination: string;
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'OWNER');
    const parsed = choice.safeParse({ tier: form.get('tier'), interval: form.get('interval') });
    if (!parsed.success) return { error: 'Pick a plan first.' };
    const { tier, interval } = parsed.data;
    if (await tooMany('plan-order', tenant.account.id, 20, 60)) return { error: TOO_MANY };

    if (form.get('way') === 'other') {
      const result = await createPlanCheckout(tenant.account.id, tier, interval);
      if (!result.url) return { error: result.error ?? 'Could not start checkout.' };
      destination = result.url;
    } else {
      const phone = String(form.get('phone') ?? '').replace(/[\s().-]/g, '');
      if (phone && !/^\+?\d{7,15}$/.test(phone)) return { error: 'Enter your WhatsApp number with the country code, like +212600000000, or leave it empty.' };
      const result = await orderPlanOnWhatsapp(tenant.account, tier, interval, phone);
      if (!result.orderId) return { error: result.error ?? 'Could not place the order.' };
      destination = `/dashboard/billing/checkout/${result.orderId}`;
    }
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
  redirect(destination);
}
