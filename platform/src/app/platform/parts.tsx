import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { StatusBadge } from '@/components/ui';
import type { MerchantState, listPlanOrders } from '@/lib/merchants';
import { formatMoney } from '@/lib/money';
import { decidePlanOrderAction } from './actions';

export const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : '');

export const moneyList = (rows: { currency: string; cents: number }[]) => rows.map((r) => formatMoney(r.cents, r.currency)).join(', ');

const STATES: Record<MerchantState, { label: string; className: string }> = {
  open: { label: 'Takes payments', className: 'border-mint/40 bg-mint/10 text-mint' },
  preview: { label: 'Preview only', className: 'border-ink-500 bg-ink-700/60 text-ink-200' },
  suspended: { label: 'Suspended', className: 'border-amber-400/40 bg-amber-400/10 text-amber-200' },
};

export function StateBadge({ state }: { state: MerchantState }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${STATES[state].className}`}>{STATES[state].label}</span>;
}

const METHOD: Record<string, string> = { whatsapp: 'WhatsApp', bank_transfer: 'Bank transfer', western_union: 'Western Union', crypto: 'Crypto' };

type PlanOrder = Awaited<ReturnType<typeof listPlanOrders>>[number];

/** Plan orders with what can be done to each. On a merchant's own page the store name is left out. */
export function PlanOrders({ orders, showStore = true }: { orders: PlanOrder[]; showStore?: boolean }) {
  return (
    <ul className="divide-y divide-ink-600">
      {orders.map((o) => {
        const open = o.status === 'PENDING' || o.status === 'AWAITING_VERIFICATION';
        const canApprove = open || o.status === 'EXPIRED';
        const phone = o.buyerPhone?.replace(/\D/g, '');
        const reference = o.txid || o.paymentReference;
        return (
          <li key={o.id} className="grid gap-4 py-5 first:pt-0 last:pb-0 lg:grid-cols-[1fr_22rem]">
            <div className="min-w-0 text-sm">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="text-base font-semibold tabular-nums text-white">{formatMoney(o.amountCents, o.currency)}</span>
                <span className="text-white">{o.plan}</span>
                <StatusBadge status={o.status} />
              </p>
              {showStore ? (
                <p className="mt-1.5">
                  {o.store ? (
                    <Link href={`/platform/merchants/${o.store.id}`} className="font-medium text-mint hover:underline">
                      {o.store.name}
                    </Link>
                  ) : (
                    'Store deleted'
                  )}
                </p>
              ) : null}
              <p className="mt-1.5 break-words text-xs text-ink-400">
                {o.ref}, {METHOD[o.paymentMethod ?? ''] ?? o.paymentMethod ?? 'no method'}, {o.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC
              </p>
              {reference ? <p className="mt-1 break-all text-xs text-ink-300">Reference given: {reference}</p> : null}
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <a href={`mailto:${o.buyerEmail}`} className="break-all text-mint hover:underline">
                  {o.buyerEmail}
                </a>
                {phone ? (
                  <a href={`https://wa.me/${phone}?text=${encodeURIComponent(`Hello, about your MethodePay order ${o.ref}: `)}`} target="_blank" rel="noreferrer" className="text-mint hover:underline">
                    WhatsApp +{phone}
                  </a>
                ) : null}
              </p>
            </div>
            {canApprove ? (
              <div className="space-y-3">
                <ActionForm action={decidePlanOrderAction} className="space-y-2">
                  <input type="hidden" name="id" value={o.id} />
                  <input type="hidden" name="decision" value="approve" />
                  <input name="note" required maxLength={300} aria-label={`What did you check for ${o.ref}?`} placeholder="What did you check?" className="input" />
                  <SubmitButton className="w-full" confirm={`Did ${formatMoney(o.amountCents, o.currency)} arrive? This turns on the plan for ${o.store?.name ?? 'the store'}.`}>
                    Payment received, turn on the plan
                  </SubmitButton>
                </ActionForm>
                {open ? <Undo id={o.id} decision="cancel" label="Cancel this order" button="Cancel order" confirm={`Cancel order ${o.ref}?`} /> : null}
              </div>
            ) : o.status === 'PAID' ? (
              <Undo id={o.id} decision="refund" label="Record a refund" button="Mark as refunded" confirm={`Mark ${o.ref} as refunded? The time it bought is taken off the plan. You send the money back yourself.`} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Undo({ id, decision, label, button, confirm }: { id: string; decision: 'cancel' | 'refund'; label: string; button: string; confirm: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-ink-300 hover:text-white">{label}</summary>
      <ActionForm action={decidePlanOrderAction} className="mt-2 space-y-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value={decision} />
        <input name="note" required maxLength={300} aria-label={`${label}: why?`} placeholder="Why?" className="input" />
        <SubmitButton variant="danger" confirm={confirm}>
          {button}
        </SubmitButton>
      </ActionForm>
    </details>
  );
}
