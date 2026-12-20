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
  /** Receipt upload, already 'off' when the store has no file storage. */
  upload: 'off' | 'optional' | 'required';
  /** Some networks are watched, so most buyers have nothing to do here. */
  watched?: boolean;
}) {
  const { nonce, fields, channels } = props;
  const draftKey = `mp-confirm-${nonce}`;
  const filesKey = `mp-confirm-files-${nonce}`;
  const inputs = useMemo(() => fields.filter((f) => f.type !== 'instructions'), [fields]);

  const [status, setStatus] = useState<Status>(props.status);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [opened, setOpened] = useState<string[]>(props.channelsOpened);
  const [chain, setChain] = useState<{ status: string; message: string; paid: boolean } | null>(null);
  const idempotency = useRef<string>('');
  const [files, setFiles] = useState<Attached[]>([]);
  const [uploading, setUploading] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  // Typed details survive closing the tab; only this device keeps them.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? '{}');
      if (saved && typeof saved === 'object') setValues(saved);
      const attached = JSON.parse(localStorage.getItem(filesKey) ?? '[]');
      if (Array.isArray(attached)) setFiles(attached.filter((a) => a && typeof a.id === 'string').slice(0, MAX_FILES));
    } catch {
      // Unreadable draft: start empty.
    }
  }, [draftKey, filesKey]);

  function keepFiles(next: Attached[]) {
    setFiles(next);
    setErrors((prev) => ({ ...prev, _upload: '' }));
    try {
      localStorage.setItem(filesKey, JSON.stringify(next));
    } catch {
      // Not kept across visits; still attached for this one.
    }
  }

  async function attach(list: FileList | null) {
    if (!list?.length || uploading) return;
    setUploading(true);
    setError(null);
    let next = files;
    try {
      for (const original of Array.from(list).slice(0, MAX_FILES - files.length)) {
        const file = await shrink(original);
        if (file.size > MAX_BYTES) {
          setErrors((prev) => ({ ...prev, _upload: `${original.name} is over 4 MB. Send a screenshot or a smaller PDF.` }));
          continue;
        }
        const body = new FormData();
        body.append('file', file, file.name);
        const res = await fetch(`/api/pay/${nonce}/files`, { method: 'POST', body });
        const json = (await res.json().catch(() => ({}))) as { error?: string; file?: Attached };
        if (!res.ok || !json.file) {
          setErrors((prev) => ({ ...prev, _upload: json.error ?? 'Could not attach that file. Please try again.' }));
          continue;
        }
        next = [...next, { id: json.file.id, name: json.file.name, size: json.file.size }];
        keepFiles(next);
      }
    } catch {
      setErrors((prev) => ({ ...prev, _upload: 'Could not reach the server. Try attaching it again.' }));
    } finally {
      setUploading(false);
      if (picker.current) picker.current.value = '';
    }
  }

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
    if (props.upload === 'required' && !files.length) missing._upload = 'Attach a screenshot or receipt of your payment.';
    if (uploading) return;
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
        body: JSON.stringify({ fields: values, idempotencyKey: idempotency.current, fileIds: files.map((f) => f.id) }),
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
      setFiles([]);
      try {
        localStorage.removeItem(draftKey);
        localStorage.removeItem(filesKey);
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
          {props.watched ? (
            <>
              {' '}
              <strong>If the page says we are watching for your payment, skip this step:</strong> we find it ourselves.
            </>
          ) : null}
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

      {(inputs.length > 0 || props.upload !== 'off') && canSubmit && status !== 'SUBMITTED' ? (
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
          {props.upload !== 'off' ? (
            <div style={{ marginTop: 14 }}>
              <span className="mp-label">
                Screenshot or receipt
                {props.upload === 'required' ? (
                  <span aria-hidden className="mp-req"> *</span>
                ) : (
                  <span style={{ color: 'var(--mp-text-faint)' }}> (optional)</span>
                )}
              </span>
              {files.length ? (
                <ul className="mp-files">
                  {files.map((f) => (
                    <li key={f.id}>
                      <span className="mp-files-name">{f.name}</span>
                      <span className="mp-fine">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                      <button type="button" className="mp-files-remove" onClick={() => keepFiles(files.filter((x) => x.id !== f.id))} aria-label={`Remove ${f.name}`}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {files.length < MAX_FILES ? (
                <label className={`mp-upload${uploading ? ' mp-upload--busy' : ''}`} aria-describedby="cf-upload-hint">
                  <input
                    ref={picker}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                    multiple
                    disabled={uploading}
                    onChange={(e) => void attach(e.target.files)}
                    className="mp-upload-input"
                  />
                  {uploading ? (
                    <>
                      <span className="mp-spinner" aria-hidden /> Attaching…
                    </>
                  ) : files.length ? (
                    '+ Add another file'
                  ) : (
                    '+ Attach a screenshot or receipt'
                  )}
                </label>
              ) : null}
              <p id="cf-upload-hint" className={errors._upload ? 'mp-field-error' : 'mp-fine'} style={{ marginTop: 5 }}>
                {errors._upload || `Photo, screenshot or PDF, up to ${MAX_FILES} files. Only the seller can see them.`}
              </p>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="mp-alert" style={{ marginTop: 12 }}>
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={sending || uploading} aria-busy={sending} className="mp-btn" style={{ marginTop: 14 }}>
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

type Attached = { id: string; name: string; size: number };
const MAX_FILES = 3;
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Phone photos are often 5-12 MB. Re-encode large images as a JPEG of at most
 * 2000 px so they fit under the upload limit; small images and PDFs go as they are.
 */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 1.5 * 1024 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    // The browser cannot decode it (some HEIC): send it and let the server decide.
    return file;
  }
}
