'use client';

import { useEffect, useState } from 'react';
import { readLinkDraft } from '@/lib/link-draft';
import { formatMoney } from '@/lib/money';

/** The payment link filled in on the website, shown before the store is created. */
export function LinkDraftNotice() {
  const [raw, setRaw] = useState('');

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('link');
    if (value && value.length <= 1000) setRaw(value);
  }, []);

  if (!raw) return null;
  const { draft, error } = readLinkDraft(raw);
  return (
    <div className="rounded-xl border border-mint/40 bg-mint/10 px-3.5 py-3 text-sm">
      <input type="hidden" name="link" value={raw} />
      <p className="font-semibold text-white">Your payment link</p>
      {draft ? (
        <p className="mt-1 break-words text-ink-200">
          {draft.title}, {formatMoney(draft.amountCents, draft.currency)}
          {!draft.to ? '' : draft.to.method === 'whatsapp' ? `, paid through WhatsApp to +${draft.to.number}` : `, paid in ${draft.to.label} to ${draft.to.address.slice(0, 6)}…${draft.to.address.slice(-6)}`}.
          You will see it as your customer would, with {draft.methods.length === 0 ? 'every payment method' : draft.methods.length === 1 ? 'the payment method you picked' : `the ${draft.methods.length} payment methods you picked`}. It takes payments once you choose a plan.
        </p>
      ) : (
        <p className="mt-1 text-red-300">{error}</p>
      )}
      <button
        type="button"
        className="mt-2 text-xs font-medium text-ink-300 underline hover:text-white"
        onClick={() => {
          setRaw('');
          window.history.replaceState(null, '', window.location.pathname);
        }}
      >
        Continue without it
      </button>
    </div>
  );
}
