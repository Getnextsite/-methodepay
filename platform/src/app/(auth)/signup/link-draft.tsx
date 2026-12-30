'use client';

import { useEffect, useState } from 'react';
import { DRAFT_PHOTO_MAX, readLinkDraft } from '@/lib/link-draft';
import { formatMoney } from '@/lib/money';

const Row = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt className="text-xs text-ink-300">{label}</dt>
    <dd className="break-all font-medium text-white">{value}</dd>
  </div>
);

/** The payment link filled in on the website, shown before the store is created. */
export function LinkDraftNotice() {
  const [raw, setRaw] = useState('');

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('link');
    if (value && value.length <= DRAFT_PHOTO_MAX) {
      setRaw(value);
      // The email for alerts is most likely the one to sign up with.
      const alerts = readLinkDraft(value).draft?.email;
      const field = document.getElementById('email') as HTMLInputElement | null;
      if (alerts && field && !field.value) field.value = alerts;
    }
  }, []);

  if (!raw) return null;
  const { draft, error } = readLinkDraft(raw);
  return (
    <div className="rounded-xl border border-mint/40 bg-mint/10 px-3.5 py-3 text-sm">
      <input type="hidden" name="link" value={raw} />
      <p className="font-semibold text-white">Your payment link</p>
      {draft ? (
        <>
          {draft.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- held in this browser until sign-up
            <img src={draft.image} alt="" className="mt-2 h-16 w-16 rounded-lg object-cover" />
          ) : null}
          <p className="mt-1 break-words text-ink-200">
            {draft.title}, {formatMoney(draft.amountCents, draft.currency)}, with{' '}
            {draft.methods.length === 0 ? 'every payment method' : draft.methods.length === 1 ? 'the payment method you picked' : `the ${draft.methods.length} payment methods you picked`}. It takes payments once your plan is paid.
          </p>
          {draft.payout || draft.whatsapp || draft.email || draft.telegram ? (
            <dl className="mt-2 space-y-1 text-ink-200">
              {draft.payout ? <Row label={`Paid to, ${draft.payout.label}`} value={draft.payout.address} /> : null}
              {draft.whatsapp ? <Row label="WhatsApp" value={`+${draft.whatsapp}`} /> : null}
              {draft.email ? <Row label="Alerts by email" value={draft.email} /> : null}
              {draft.telegram ? <Row label="Alerts on Telegram" value={draft.telegram} /> : null}
            </dl>
          ) : null}
        </>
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
