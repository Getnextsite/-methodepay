import type { PlanTier } from '@prisma/client';
import { PLAN_PRICING, PLANS } from '@/lib/entitlements';
import { formatMoney } from '@/lib/money';

export type PlanChoice = { tier: Exclude<PlanTier, 'FREE'>; interval: 'month' | 'year' };

/** The plan picked on the pricing page, from the address or the form. */
export function readPlanChoice(plan: unknown, interval: unknown): PlanChoice | null {
  const tier = String(plan ?? '').toUpperCase();
  return Object.hasOwn(PLAN_PRICING, tier) ? { tier: tier as PlanChoice['tier'], interval: interval === 'year' ? 'year' : 'month' } : null;
}

export function PlanSummary({ tier, interval }: PlanChoice) {
  return (
    <div className="flex items-baseline justify-between gap-3 rounded-xl border border-mint/40 bg-mint/10 px-3.5 py-3 text-sm">
      <input type="hidden" name="plan" value={tier} />
      <input type="hidden" name="interval" value={interval} />
      <p>
        <span className="font-semibold text-white">{PLANS[tier].label} plan</span>
        <span className="block text-ink-200">You pay on the next page.</span>
      </p>
      <p className="shrink-0 text-white">
        <span className="font-semibold">{formatMoney(PLAN_PRICING[tier][interval], 'USD')}</span> a {interval}
      </p>
    </div>
  );
}
