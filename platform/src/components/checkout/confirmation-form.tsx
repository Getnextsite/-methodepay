'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { FieldDef } from '@/lib/confirmation/profile';

type Channel = 'whatsapp' | 'email' | 'telegram';
type Requirement = 'optional' | 'required';
type ChannelLink = { url: string; requirement: Requirement; qr?: string | null };
type Status = 'AWAITING_SUBMISSION' | 'SUBMITTED' | 'UNDER_REVIEW' | 'INFO_REQUESTED' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'NOT_REQUIRED';

const CHANNEL_TEXT: Record<Channel, { button: string; opened: string }> = {
  whatsapp: { button: 'Confirm on WhatsApp', opened: 'WhatsApp' },
  email: { button: 'Confirm by email', opened: 'your email app' },
  telegram: { button: 'Message on Telegram', opened: 'Telegram' },
};

/**
 * The buyer confirming a payment, built from the merchant's profile for this
 * payment method: only the fields and channels it asks for.
 *
 * Nothing on this screen marks the order paid, and the wording never suggests
 * it: a manual payment is settled when the merchant sees the money.
 */
export function ConfirmationForm(props: {
  nonce: string;
  paymentId: string;
  orderRef: string;
  status: Status;
  rule: 'any' | 'all';
  instructions: string;
  fields: FieldDef[];
  channels: Partial<Record<Channel, ChannelLink>>;
  channelsOpened: string[];
  infoRequest: string | null;
  decisionNote: string | null;
}) {
  const { nonce, fields, channels } = props;
  const draftKey = `mp-confirm-${nonce}`;
  const inputs = useMemo(() => fields.filter((f) => f.type !== 'instructions'), [fields]);

  const [status, setStatus] = useState<Status>(props.status);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [opened, setOpened] = useState<string[]>(props.channelsOpened);
  const [chain, setChain] = useState<{ status: string; message: string; paid: boolean } | null>(null);
  const idempotency = useRef<string>('');

  // Typed details survive closing the tab; only this device keeps them.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? '{}');
      if (saved && typeof saved === 'object') setValues(saved);
    } catch {
      // Unreadable draft: start empty.
    }
  }, [draftKey]);

  function update(key: string, value: string) {
    setValues((prev) => {
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem(draftKey, JSON.stringify(next));
      } catch {
        // Storage full or blocked: the form still works.
      }
      return next;
    });
    setErrors((prev) => ({ ...prev, [key]: '' }));
  }

  function openChannel(channel: Channel) {
    setOpened((prev) => (prev.includes(channel) ? prev : [...prev, channel]));
    // The link opens whatever happens here; recording it is best effort.
    void fetch(`/api/pay/${nonce}/confirmation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel }),
      keepalive: true,
    })
      .then((res) => res.json())
      .then((json: { status?: Status }) => {
        if (json.status) setStatus(json.status);
      })
      .catch(() => {});
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    const missing: Record<string, string> = {};
    for (const f of inputs) if (f.required && !String(values[f.key] ?? '').trim()) missing[f.key] = `${f.label} is required.`;
    if (Object.keys(missing).length) {
      setErrors(missing);
      setError('Fill in the required fields.');
      return;
    }
    if (!idempotency.current) idempotency.current = crypto.randomUUID();
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/pay/${nonce}/confirmation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: values, idempotencyKey: idempotency.current }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        fields?: Record<string, string> | null;
        status?: Status;
        chain?: { status: string; message: string } | null;
        paid?: boolean;
      };
      if (!res.ok) {
        setErrors(json.fields ?? {});
        setError(json.error ?? 'Could not send that. Please try again.');
        // A rejected attempt may be corrected and sent again as a new one.
        if (res.status === 422) idempotency.current = '';
        return;
      }
      idempotency.current = '';
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // Nothing to clear.
      }
      if (json.chain) setChain({ ...json.chain, paid: json.paid === true });
      setStatus(json.status ?? 'SUBMITTED');
    } catch {
      setError('Could not reach the server. Your details are kept; try again.');
    } finally {
      setSending(false);
    }
  }

  const channelList = (Object.keys(channels) as Channel[]).filter((c) => channels[c]);
  const required = channelList.filter((c) => channels[c]?.requirement === 'required');
  const canSubmit = status === 'AWAITING_SUBMISSION' || status === 'INFO_REQUESTED' || status === 'SUBMITTED';
  const qr = channels.whatsapp?.qr ?? null;

  if (chain?.paid || status === 'APPROVED') {
    return (
      <Done title="Payment confirmed" body={chain?.message ?? 'The seller has confirmed your payment.'}>
        <a href={`/o/${nonce}`} className="mp-btn" style={{ marginTop: 12, display: 'block', textAlign: 'center', textDecoration: 'none' }}>
          See your order
        </a>
      </Done>
    );
  }
  if (status === 'REJECTED') {
    return <Done title="The seller could not confirm this payment" body={props.decisionNote ?? 'Contact the seller if you think this is a mistake.'} tone="bad" />;
  }
  if (status === 'EXPIRED') {
    return <Done title="The time to confirm has run out" body="Contact the seller with your Payment ID if you already paid." tone="bad" />;
  }

  return (
    <div className="mp-confirm">
      <p className="mp-confirm-title">{status === 'INFO_REQUESTED' ? 'The seller needs more information' : 'Already paid? Confirm it with the seller'}</p>

      {status === 'INFO_REQUESTED' && props.infoRequest ? (
        <p role="status" className="mp-info" style={{ whiteSpace: 'pre-line' }}>
          {props.infoRequest}
        </p>
      ) : (
        <p className="mp-confirm-sub">
          Quote your Payment ID <strong className="mp-confirm-ref">{props.paymentId}</strong> so they can match your payment.
          Your order is activated once they confirm the money arrived.
        </p>
      )}

      {props.instructions ? (
        <p className="mp-note" style={{ whiteSpace: 'pre-line' }}>
          {props.instructions}
        </p>
      ) : null}

      {status === 'SUBMITTED' || status === 'UNDER_REVIEW' ? (
        <div role="status" className="mp-confirm-done">
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
            {status === 'UNDER_REVIEW' ? 'The seller is reviewing your payment.' : 'Thanks, the seller has been told.'}
          </p>
          <p className="mp-note" style={{ marginTop: 6 }}>
            {chain && (chain.status === 'pending' || chain.status === 'verified')
              ? `${chain.message} Your order is activated automatically once it is confirmed.`
              : 'You will get an email as soon as they confirm. You can close this page and come back to it with the same link.'}
          </p>
        </div>
      ) : null}

      {channelList.length && status !== 'UNDER_REVIEW' ? (
        <div className={`mp-confirm-channels${qr ? ' mp-confirm-channels--qr' : ''}`}>
          <div className="mp-confirm-buttons">
            {channelList.map((c) => (
              <a
                key={c}
                className={`mp-confirm-btn${c === 'whatsapp' ? ' mp-confirm-btn--wa' : ''}`}
                href={channels[c]!.url}
                target={c === 'email' ? undefined : '_blank'}
                rel="noreferrer"
                onClick={() => openChannel(c)}
              >
                {CHANNEL_TEXT[c].button}
                {props.rule === 'all' && channels[c]!.requirement === 'required' ? (opened.includes(c) ? ' ✓' : ' (required)') : ''}
              </a>
            ))}
            <p className="mp-fine">The message is prefilled with your Payment ID. Remember to press send.</p>
          </div>
          {qr ? (
            <div className="mp-confirm-qr">
              {/* eslint-disable-next-line @next/next/no-img-element -- inline data URL */}
              <img src={qr} alt="QR code: open WhatsApp on your phone with your Payment ID" width={132} height={132} />
              <span>Scan to continue on your phone</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {opened.length && status === 'AWAITING_SUBMISSION' && props.rule === 'all' && required.some((c) => !opened.includes(c)) ? (
        <p className="mp-note">Still to do: {required.filter((c) => !opened.includes(c)).map((c) => CHANNEL_TEXT[c].opened).join(', ')}.</p>
      ) : null}

      {inputs.length && canSubmit && status !== 'SUBMITTED' ? (
        <form onSubmit={submit} className="mp-confirm-form" noValidate>
          {channelList.length && props.rule === 'any' ? <p className="mp-confirm-or">or send the details here</p> : null}
          {fields.map((f) =>
            f.type === 'instructions' ? (
              <p key={f.key} className="mp-note" style={{ whiteSpace: 'pre-line' }}>
                {f.help}
              </p>
            ) : (
              <div key={f.key} style={{ marginTop: 12 }}>
                <label htmlFor={`cf-${f.key}`} className="mp-label">
                  {f.label}
                  {f.required ? (
                    <span aria-hidden className="mp-req"> *</span>
                  ) : (
                    <span style={{ color: 'var(--mp-text-faint)' }}> (optional)</span>
                  )}
                </label>
                <input
                  id={`cf-${f.key}`}
                  value={values[f.key] ?? ''}
                  onChange={(e) => update(f.key, e.target.value)}
                  required={f.required}
                  aria-invalid={errors[f.key] ? true : undefined}
                  aria-describedby={errors[f.key] || f.help ? `cf-${f.key}-hint` : undefined}
                  {...inputProps(f.type)}
                />
                {errors[f.key] || f.help ? (
                  <p id={`cf-${f.key}-hint`} className={errors[f.key] ? 'mp-field-error' : 'mp-fine'} style={{ marginTop: 5 }}>
                    {errors[f.key] || f.help}
                  </p>
                ) : null}
              </div>
            ),
          )}
          {error ? (
            <p role="alert" className="mp-alert" style={{ marginTop: 12 }}>
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={sending} aria-busy={sending} className="mp-btn" style={{ marginTop: 14 }}>
            {sending ? (
              <>
                <span className="mp-spinner" aria-hidden /> Sending…
              </>
            ) : status === 'INFO_REQUESTED' ? (
              'Send the information'
            ) : (
              'I have paid'
            )}
          </button>
        </form>
      ) : null}
    </div>
  );
}

function inputProps(type: FieldDef['type']): React.InputHTMLAttributes<HTMLInputElement> & { className: string } {
  switch (type) {
    case 'txid':
    case 'reference':
      return { className: 'mp-input mp-input--mono', autoComplete: 'off', spellCheck: false, maxLength: 200 };
    case 'email':
      return { className: 'mp-input', type: 'email', autoComplete: 'email', maxLength: 190 };
    case 'phone':
      return { className: 'mp-input', type: 'tel', autoComplete: 'tel', maxLength: 30 };
    case 'date':
      return { className: 'mp-input', type: 'date' };
    case 'amount':
      return { className: 'mp-input', inputMode: 'decimal', maxLength: 20 };
    default:
      return { className: 'mp-input', maxLength: 500 };
  }
}

function Done({ title, body, tone, children }: { title: string; body: string; tone?: 'bad'; children?: React.ReactNode }) {
  return (
    <div role="status" className={tone === 'bad' ? 'mp-confirm-done mp-confirm-done--bad' : 'mp-confirm-done'}>
      <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{title}</p>
      <p className="mp-note" style={{ marginTop: 6, whiteSpace: 'pre-line' }}>
        {body}
      </p>
      {children}
    </div>
  );
}
