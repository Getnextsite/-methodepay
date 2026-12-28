'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatMoney } from '@/lib/money';
import { discountOn, itemName } from '@/lib/items';
import type { CustomField } from '@/lib/checkout/custom-fields';
import type { AvailableMethod } from '@/lib/gateway/types';
import { MethodIcon } from './method-icon';
import { WhatsappPanel } from './whatsapp-panel';
import type { ItemChoices } from './item-choices';

export type CheckoutFormProps = Partial<ItemChoices> & {
  productId: string;
  productName: string;
  currency: string;
  priceCents: number;
  methods: AvailableMethod[];
  fieldVisibility: Record<string, string>;
  customFields: CustomField[];
  /** Show the page, take nothing: the store has no plan yet, or it is a visitor's demo link. */
  preview?: boolean | 'demo';
  /** Shown inside the merchant's own page. */
  embedded?: boolean;
  requiresShipping: boolean;
  /** One-click add-on above the pay button; null when off. */
  bump?: {
    headline: string;
    title: string;
    description: string;
    priceCents: number;
    originalPriceCents: number;
    imageUrl: string;
    badge: string;
  } | null;
  /** Name and email carried over from an upsell. */
  prefill?: { name: string; email: string } | null;
  /** Discount code carried in from a recovery email; applied on load. */
  couponPrefill?: string;
  /** False on a payment link, where the merchant set the exact amount. */
  allowCoupons?: boolean;
  guarantee: { title: string; text: string; days: number } | null;
  renewalOfRef?: string;
  /**
   * Ask how they want to pay before asking who they are. For a buyer who has
   * already decided, the rail is the only question that remains.
   */
  methodsFirst?: boolean;
  /** Render the rails as a grid of tiles rather than a stacked list. */
  tiles?: boolean;
  /**
   * Drop the subtotal line when the layout already prints the price elsewhere.
   * The discount field and the payable total always stay: a buyer holding a
   * code needs somewhere to type it, whatever the layout.
   */
  compactTotals?: boolean;
  /** Bigger pay button, for layouts where it is the only thing on screen. */
  largeCta?: boolean;
  /** Rendered above the submit button; the merchant trust block. */
  children?: React.ReactNode;
};

type Totals = { rule: Parameters<typeof discountOn>[1] | null; couponLabel: string | null; couponError: string | null };

const BUYER_FIELDS = [
  { key: 'phone', name: 'buyerPhone', label: 'Phone', type: 'tel', autoComplete: 'tel' },
  { key: 'country', name: 'buyerCountry', label: 'Country', type: 'country', autoComplete: 'country' },
  { key: 'address1', name: 'buyerAddress1', label: 'Address', type: 'text', autoComplete: 'address-line1' },
  { key: 'address2', name: 'buyerAddress2', label: 'Address line 2', type: 'text', autoComplete: 'address-line2' },
  { key: 'city', name: 'buyerCity', label: 'City', type: 'text', autoComplete: 'address-level2' },
  { key: 'state', name: 'buyerState', label: 'State / region', type: 'text', autoComplete: 'address-level1' },
  { key: 'postalCode', name: 'buyerPostalCode', label: 'Postal code', type: 'text', autoComplete: 'postal-code' },
  { key: 'company', name: 'buyerCompany', label: 'Company', type: 'text', autoComplete: 'organization' },
  { key: 'note', name: 'buyerNote', label: 'Order note', type: 'textarea', autoComplete: 'off' },
] as const;

// A short list covering the regions these rails actually serve, plus a free
// text fallback so nobody is locked out by an incomplete dropdown.
const COUNTRIES = [
  'US', 'CA', 'GB', 'IE', 'FR', 'DE', 'ES', 'IT', 'NL', 'BE', 'PT', 'PL', 'SE', 'NO', 'DK', 'FI',
  'CH', 'AT', 'CZ', 'RO', 'GR', 'TR', 'RU', 'UA', 'AE', 'SA', 'QA', 'KW', 'EG', 'MA', 'DZ', 'TN',
  'NG', 'GH', 'KE', 'TZ', 'UG', 'ZA', 'SN', 'CI', 'CM', 'IN', 'PK', 'BD', 'LK', 'NP', 'ID', 'MY',
  'SG', 'PH', 'TH', 'VN', 'CN', 'JP', 'KR', 'AU', 'NZ', 'BR', 'AR', 'CL', 'CO', 'PE', 'MX',
];

export function CheckoutForm(props: CheckoutFormProps) {
  const {
    productId,
    productName,
    currency,
    priceCents,
    methods: everyMethod,
    variants = [],
    variantLabel = 'Option',
    maxQuantity = 1,
    left = null,
    fieldVisibility,
    customFields,
    requiresShipping,
    renewalOfRef,
    bump = null,
    prefill = null,
    couponPrefill = '',
    allowCoupons = true,
    methodsFirst = false,
    tiles = false,
    compactTotals = false,
    largeCta = false,
    embedded = false,
    preview = false,
    children,
  } = props;

  const [picked, setMethod] = useState('');
  const [variantId, setVariantId] = useState(variants.length === 1 ? variants[0].id : '');
  const [quantity, setQuantity] = useState('1');
  const [coupon, setCoupon] = useState(couponPrefill);
  const [totals, setTotals] = useState<Totals>({
    rule: null,
    couponLabel: null,
    couponError: null,
  });
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [goTo, setGoTo] = useState<string | null>(null);
  const [bumpOn, setBumpOn] = useState(false);
  // Set when the store asks this buyer to prove their email before paying.
  const [verify, setVerify] = useState<{ email: string; token: string } | null>(null);
  const [code, setCode] = useState('');
  const [codeNote, setCodeNote] = useState<string | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const askingCode = Boolean(verify && !verify.token);
  useEffect(() => {
    if (askingCode) codeInput.current?.focus();
  }, [askingCode]);

  const variant = variants.find((v) => v.id === variantId) ?? null;
  const units = Math.min(maxQuantity, Math.max(1, Math.floor(Number(quantity)) || 1));
  const unitsLeft = variants.length ? (variant?.left ?? null) : left;
  const most = Math.max(1, Math.min(maxQuantity, unitsLeft ?? maxQuantity));
  const unitCents = variant?.priceCents ?? priceCents;
  const itemCents = unitCents * units;
  // Until an option is chosen the total can still change.
  const undecided = variants.length > 0 && !variant;
  // Some ways to pay have a minimum, so a bigger order can open one.
  const methods = useMemo(() => everyMethod.filter((m) => undecided || m.minCents <= itemCents), [everyMethod, undecided, itemCents]);
  const method = methods.some((m) => m.key === picked) ? picked : (methods[0]?.key ?? '');
  const discountCents = totals.rule ? discountOn(itemCents, totals.rule) : 0;

  const selected = useMemo(() => methods.find((m) => m.key === method) ?? null, [methods, method]);
  const fromPrefix = undecided && variants.some((v) => v.priceCents !== variants[0].priceCents) ? 'From ' : '';
  const bumpCents = bump && bumpOn ? bump.priceCents : 0;
  // Coupons apply to the product only, never to the add-on.
  const total = Math.max(0, itemCents - discountCents) + bumpCents;

  // Physical goods need somewhere to go, whatever the merchant chose to ask
  // for. Shipping beats the field-visibility setting rather than the reverse.
  const visibility = useMemo(() => {
    const v = { ...fieldVisibility };
    if (requiresShipping) {
      for (const key of ['address1', 'city', 'postalCode', 'country'] as const) {
        if (v[key] !== 'required') v[key] = 'required';
      }
    }
    return v;
  }, [fieldVisibility, requiresShipping]);

  // A code from a recovery email is applied once, straight away.
  useEffect(() => {
    if (couponPrefill) void applyCoupon();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  async function applyCoupon() {
    if (!coupon.trim()) return;
    setCheckingCoupon(true);
    setTotals((t) => ({ ...t, couponError: null }));
    try {
      const res = await fetch('/api/checkout/coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, code: coupon.trim() }),
      });
      const json = (await res.json()) as {
        valid?: boolean;
        discountCents?: number;
        rule?: Totals['rule'];
        label?: string;
        reason?: string;
      };
      if (json.valid) {
        setTotals({
          rule: json.rule ?? null,
          couponLabel: json.label ?? 'Discount applied',
          couponError: null,
        });
      } else {
        setTotals({
          rule: null,
          couponLabel: null,
          couponError: json.reason ?? 'That coupon is not valid.',
        });
      }
    } catch {
      setTotals((t) => ({ ...t, couponError: 'Could not check that coupon. Try again.' }));
    } finally {
      setCheckingCoupon(false);
    }
  }

  async function requestCode(email: string) {
    setCodeNote('Sending your code…');
    const { ok, json } = await postJson('/api/checkout/verify', { productId, email });
    setCodeNote(ok ? `We sent a 6-digit code to ${email}. It can take a minute; check spam too.` : null);
    if (!ok) setError(json.error ?? 'We could not send the code. Try again.');
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview) return;
    if (submitting) return;
    // Shows the buyer the first field that still needs an answer.
    if (!event.currentTarget.reportValidity()) return;
    setError(null);
    setSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const payload: Record<string, unknown> = { productId, paymentMethod: method };
    formData.forEach((value, key) => {
      if (typeof value !== 'string') return;
      // Several ticked boxes share one name.
      const had = payload[key];
      payload[key] = key.startsWith('custom_') && had !== undefined ? [had, value].flat() : value;
    });
    if (totals.couponLabel) payload.couponCode = coupon.trim();
    if (renewalOfRef) payload.renewalOfRef = renewalOfRef;
    if (bump && bumpOn) payload.orderBump = true;

    const email = String(payload.buyerEmail ?? '').trim();
    try {
      // A code belongs to one address; a corrected email starts over.
      if (verify && verify.email === email) {
        let token = verify.token;
        if (!token) {
          const { ok, json } = await postJson('/api/checkout/verify', { productId, email, code: code.trim() });
          if (!ok || !json.token) {
            setError(json.error ?? 'That code is not right.');
            return;
          }
          token = json.token;
          setVerify({ email, token });
        }
        payload.emailToken = token;
      }

      const { json } = await postJson('/api/checkout', payload);
      if (json.verifyEmail) {
        setVerify({ email, token: '' });
        setCode('');
        await requestCode(email);
        return;
      }
      if (json.url) {
        // Payment pages refuse to open inside another site, so the whole page goes.
        if (embedded && window.top && window.top !== window) {
          setGoTo(json.url);
          try {
            window.top.location.href = json.url;
          } catch {
            // The browser wants a click: the button below is one.
          }
          return;
        }
        window.location.href = json.url;
        return;
      }
      setError(json.error ?? 'Something went wrong. Please try again.');
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (everyMethod.length === 0) {
    return (
      <div className="mp-panel">
        <p style={{ margin: 0, fontWeight: 600 }}>No payment methods available</p>
        <p className="mp-note" style={{ marginTop: 6 }}>
          This store has not finished setting up a way to pay. Please contact the seller.
        </p>
      </div>
    );
  }

  const item =
    variants.length > 0 || maxQuantity > 1 ? (
      <div className="mp-fields">
        {variants.length > 0 ? (
          <fieldset>
            <legend className="mp-label">
              {variantLabel}
              <span aria-hidden className="mp-req"> *</span>
            </legend>
            <div className="mp-choices">
              {variants.map((v) => (
                <label key={v.id} className={`mp-choice${v.left === 0 ? ' mp-choice--off' : ''}`}>
                  <input type="radio" name="variantId" value={v.id} required disabled={v.left === 0} checked={v.id === variantId} onChange={() => setVariantId(v.id)} />
                  <span>
                    {v.name}
                    {variants.some((o) => o.priceCents !== v.priceCents) ? <strong> {money(v.priceCents, currency)}</strong> : null}
                    {v.left !== null ? <span className="mp-choice-note">{v.left === 0 ? 'Sold out' : `Only ${v.left} left`}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {maxQuantity > 1 ? (
          <Field label="Quantity" name="quantity" hint={most < maxQuantity ? undefined : `Up to ${maxQuantity} per order.`}>
            <div className="mp-qty">
              <button type="button" aria-label="One fewer" disabled={units <= 1} onClick={() => setQuantity(String(units - 1))}>
                −
              </button>
              <input
                id="quantity"
                name="quantity"
                type="number"
                inputMode="numeric"
                min={1}
                max={most}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="mp-input"
              />
              <button type="button" aria-label="One more" disabled={units >= most} onClick={() => setQuantity(String(units + 1))}>
                +
              </button>
            </div>
          </Field>
        ) : null}
      </div>
    ) : null;

  const details = (
    <fieldset disabled={Boolean(preview)}>
      <legend className="mp-legend">Your details</legend>
      <div className="mp-fields">
        <div className="mp-fields mp-fields--2">
          <Input name="buyerName" label="Full name" required autoComplete="name" defaultValue={prefill?.name} />
          <Input
            name="buyerEmail"
            label="Email"
            type="email"
            required
            autoComplete="email"
            defaultValue={prefill?.email}
          />
        </div>

        {BUYER_FIELDS.filter((f) => visibility[f.key] && visibility[f.key] !== 'hidden').map(
          (field) => {
            const required = visibility[field.key] === 'required';
            if (field.type === 'textarea') {
              return (
                <Field key={field.key} label={field.label} name={field.name} required={required}>
                  <textarea
                    id={field.name}
                    name={field.name}
                    rows={3}
                    required={required}
                    className="mp-input"
                  />
                </Field>
              );
            }
            if (field.type === 'country') {
              return (
                <Field key={field.key} label={field.label} name={field.name} required={required}>
                  <input
                    id={field.name}
                    name={field.name}
                    list="mp-countries"
                    required={required}
                    autoComplete="country"
                    placeholder="US"
                    maxLength={2}
                    className="mp-input mp-input--upper"
                  />
                  <datalist id="mp-countries">
                    {COUNTRIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </Field>
              );
            }
            return (
              <Input
                key={field.key}
                name={field.name}
                label={field.label}
                type={field.type}
                required={required}
                autoComplete={field.autoComplete}
              />
            );
          },
        )}

        {customFields.map((field) => (
          <CustomInput key={field.id} field={field} />
        ))}
      </div>
    </fieldset>
  );

  const payment = (
    <fieldset>
      <legend className="mp-legend">How would you like to pay?</legend>
      {methods.length === 0 ? <p className="mp-note">No way to pay is available for this amount. Order more, or contact the seller.</p> : null}
      <div className={`mp-methods${tiles ? ' mp-methods--tiles' : ''}`}>
        {methods.map((option) => {
          const active = option.key === method;
          const row = (
            <label
              className={`mp-method${active ? ' mp-method--on' : ''}`}
              style={tiles ? { position: 'relative' } : undefined}
            >
              <input
                type="radio"
                name="paymentMethod"
                value={option.key}
                checked={active}
                onChange={() => setMethod(option.key)}
              />
              <span className="mp-method-body">
                <span className="mp-method-head">
                  {option.iconUrl ? (
                    // A merchant with the rights to the real artwork wins.
                    // eslint-disable-next-line @next/next/no-img-element -- merchant-hosted icon
                    <img src={option.iconUrl} alt="" style={{ height: 34, width: "auto" }} />
                  ) : (
                    <MethodIcon rail={option.key} tone={option.tone} size={34} />
                  )}
                  <span className="mp-method-name">{option.label}</span>
                  {option.recommended ? <span className="mp-tag">Recommended</span> : null}
                </span>
                {option.description ? (
                  <span className="mp-method-desc">{option.description}</span>
                ) : null}
              </span>
            </label>
          );
          return (
            <div key={option.key} className={active && option.chat ? 'mp-method-wrap' : undefined}>
              {row}
              {active && option.chat ? (
                <WhatsappPanel
                  chat={option.chat}
                  product={itemName(productName, variant?.name, units)}
                  totalCents={total}
                  currency={currency}
                  submitting={submitting}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      {selected?.kycNotice ? (
        <p className="mp-panel mp-note" style={{ marginTop: 12 }}>
          {selected.kycNotice}
        </p>
      ) : null}

      {selected?.requiresGiftCard ? (
        <div className="mp-fields" style={{ marginTop: 14 }}>
          <Field
            label="Gift card code"
            name="giftCardCode"
            required
            hint="16 characters, as printed on the card."
          >
            <input
              id="giftCardCode"
              name="giftCardCode"
              required
              minLength={14}
              maxLength={25}
              autoComplete="off"
              spellCheck={false}
              className="mp-input mp-input--mono"
            />
          </Field>
          <Field label="Which Amazon region is it for?" name="giftCardCountry">
            <input
              id="giftCardCountry"
              name="giftCardCountry"
              list="mp-countries"
              maxLength={2}
              placeholder="US"
              className="mp-input mp-input--upper"
            />
          </Field>
          <p className="mp-fine">
            Your code is encrypted and reviewed by the seller by hand. Your order stays pending until
            they confirm it — no balance is checked or redeemed automatically.
          </p>
        </div>
      ) : null}
    </fieldset>
  );

  return (
    <form className="mp-form" onSubmit={onSubmit} noValidate>
      <div className="mp-stack" style={{ ['--mp-gap' as string]: '22px' }}>
        {preview ? (
          <div className="mp-panel mp-panel--primary" role="note">
            <p style={{ margin: 0, fontWeight: 600 }}>{preview === 'demo' ? 'This is a demo' : 'This is a preview'}</p>
            <p className="mp-note" style={{ marginTop: 6 }}>
              {preview === 'demo' ? 'It shows what a customer would see. Nobody can pay on it, so please do not send any money.' : <>This store is not taking payments yet. Please do not send any money. If it is your store,{' '}
              <a href="/dashboard/billing" target="_top" style={{ color: 'var(--mp-primary)', textDecoration: 'underline' }}>
                choose a plan
              </a>{' '}
              to start receiving money.</>}
            </p>
          </div>
        ) : null}
        {item}
        {methodsFirst ? payment : details}
        {methodsFirst ? details : payment}

        {bump && !preview ? (
          <div className={`mp-bump${bumpOn ? ' mp-bump--on' : ''}`}>
            {bump.headline ? <p className="mp-bump-head">{bump.headline}</p> : null}
            <label className="mp-bump-box">
              <input
                type="checkbox"
                checked={bumpOn}
                onChange={(e) => setBumpOn(e.target.checked)}
                className="mp-bump-check"
              />
              {bump.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- merchant-hosted image
                <img src={bump.imageUrl} alt="" className="mp-bump-img" loading="lazy" />
              ) : null}
              <span className="mp-bump-text">
                <span className="mp-bump-title">
                  {bump.title}
                  {bump.badge ? <span className="mp-bump-badge">{bump.badge}</span> : null}
                </span>
                {bump.description ? <span className="mp-bump-desc">{bump.description}</span> : null}
                <span className="mp-bump-price">
                  {bump.originalPriceCents > bump.priceCents ? (
                    <s>{money(bump.originalPriceCents, currency)}</s>
                  ) : null}
                  <strong>+{money(bump.priceCents, currency)}</strong>
                </span>
              </span>
            </label>
          </div>
        ) : null}

        <div className="mp-panel">
            {allowCoupons && !preview ? (
            <div className="mp-coupon">
              <input
                value={coupon}
                onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                placeholder="Discount code"
                aria-label="Discount code"
                className="mp-input mp-input--upper"
              />
              <button
                type="button"
                onClick={applyCoupon}
                disabled={checkingCoupon || !coupon.trim()}
                className="mp-btn-ghost"
              >
                {checkingCoupon ? 'Checking…' : 'Apply'}
              </button>
            </div>
            ) : null}
            {totals.couponLabel ? (
              <p role="status" className="mp-ok" style={{ marginTop: 10 }}>
                {totals.couponLabel} applied.
              </p>
            ) : null}
            {totals.couponError ? (
              <p role="alert" className="mp-alert" style={{ marginTop: 10 }}>
                {totals.couponError}
              </p>
            ) : null}

            <dl className="mp-totals" style={{ marginTop: 15 }}>
              {compactTotals && discountCents === 0 && !item ? null : (
                <div className="mp-totals-row">
                  <dt>{units > 1 ? `${units} × ${money(unitCents, currency)}` : 'Subtotal'}</dt>
                  <dd>{fromPrefix}{money(itemCents, currency)}</dd>
                </div>
              )}
              {bumpCents > 0 && bump ? (
                <div className="mp-totals-row">
                  <dt>{bump.title}</dt>
                  <dd>+ {money(bumpCents, currency)}</dd>
                </div>
              ) : null}
              {discountCents > 0 ? (
                <div className="mp-totals-row mp-totals-row--off">
                  <dt>Discount</dt>
                  <dd>− {money(discountCents, currency)}</dd>
                </div>
              ) : null}
              <div className="mp-totals-row mp-totals-row--sum">
                <dt>Total</dt>
                <dd>{fromPrefix}{money(total, currency)}</dd>
              </div>
            </dl>
          </div>

        {children}

        {verify && askingCode ? (
          <div className="mp-panel mp-panel--primary">
            <p style={{ margin: 0, fontWeight: 600 }}>Confirm your email</p>
            <p className="mp-note" role="status" style={{ margin: '6px 0 12px' }}>
              {codeNote ?? 'Enter the 6-digit code from your email.'}
            </p>
            <div className="mp-coupon">
              <input
                // Focus scrolls it into view: the buyer may have pressed a button far above.
                ref={codeInput}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                aria-label="6-digit code from your email"
                className="mp-input mp-input--mono"
              />
              <button
                type="button"
                className="mp-btn-ghost"
                disabled={submitting}
                onClick={() => {
                  setError(null);
                  void requestCode(verify.email).catch(() => setError('Could not reach the server. Try again.'));
                }}
              >
                Send again
              </button>
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="mp-alert">
            {error}
          </p>
        ) : null}

        {goTo ? (
          <a href={goTo} target="_top" className="mp-btn" style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}>
            Continue to payment
          </a>
        ) : null}
        <div hidden={Boolean(goTo)}>
          <button
            type="submit"
            disabled={Boolean(preview) || submitting || !method}
            className={`mp-btn${largeCta ? ' mp-btn--lg' : ''}`}
          >
            {preview ? 'Not taking payments yet' : submitting ? (askingCode ? 'One moment…' : 'Taking you to payment…') : undecided ? `Choose your ${variantLabel.toLowerCase()}` : `${askingCode ? 'Confirm and pay' : 'Pay'} ${money(total, currency)}`}
          </button>
          <p hidden={Boolean(preview)} className="mp-fine" style={{ marginTop: 12, textAlign: 'center' }}>
            You will see exactly what to do next before anything is charged.
          </p>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- bits

/** A question the store added itself. */
function CustomInput({ field }: { field: CustomField }) {
  const name = `custom_${field.id}`;
  const hint = field.help || undefined;
  if (field.type === 'select') {
    return (
      <Field label={field.label} name={name} required={field.required} hint={hint}>
        <select id={name} name={name} required={field.required} defaultValue="" className="mp-input">
          <option value="">Select…</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </Field>
    );
  }
  if (field.type === 'radio' || field.type === 'checkboxes') {
    const several = field.type === 'checkboxes';
    return (
      <fieldset>
        <legend className="mp-label">
          {field.label}
          {field.required ? <span aria-hidden className="mp-req"> *</span> : null}
        </legend>
        <div className="mp-choices">
          {field.options.map((o) => (
            <label key={o} className="mp-choice">
              <input type={several ? 'checkbox' : 'radio'} name={name} value={o} required={!several && field.required} />
              <span>{o}</span>
            </label>
          ))}
        </div>
        {hint ? <p className="mp-fine" style={{ marginTop: 5 }}>{hint}</p> : null}
      </fieldset>
    );
  }
  if (field.type === 'checkbox') {
    return (
      <div>
        <label className="mp-check">
          <input type="checkbox" name={name} value="Yes" required={field.required} />
          <span>
            {field.label}
            {field.required ? <span aria-hidden className="mp-req"> *</span> : null}
            {field.link ? (
              <>
                {' '}
                <a href={field.link} target="_blank" rel="noreferrer noopener">
                  Read
                </a>
              </>
            ) : null}
          </span>
        </label>
        {hint ? <p className="mp-fine" style={{ marginTop: 5 }}>{hint}</p> : null}
      </div>
    );
  }
  return (
    <Field label={field.label} name={name} required={field.required} hint={hint}>
      {field.type === 'textarea' ? (
        <textarea id={name} name={name} rows={3} maxLength={500} required={field.required} className="mp-input" />
      ) : (
        <input id={name} name={name} type="text" maxLength={500} required={field.required} className="mp-input" />
      )}
    </Field>
  );
}

type Reply = { url?: string; error?: string; verifyEmail?: boolean; token?: string };

async function postJson(path: string, body: unknown): Promise<{ ok: boolean; json: Reply }> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, json: (await res.json()) as Reply };
}

function Field({
  label,
  name,
  required = false,
  hint,
  children,
}: {
  label: string;
  name: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={name} className="mp-label">
        {label}
        {required ? (
          <span aria-hidden className="mp-req">
            {' '}
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? (
        <p className="mp-fine" style={{ marginTop: 5 }}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function Input({
  name,
  label,
  type = 'text',
  required = false,
  autoComplete,
  defaultValue,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  defaultValue?: string;
}) {
  if (type === 'textarea') {
    return (
      <Field label={label} name={name} required={required}>
        <textarea id={name} name={name} rows={3} required={required} className="mp-input" />
      </Field>
    );
  }
  return (
    <Field label={label} name={name} required={required}>
      <input
        id={name}
        name={name}
        type={type}
        required={required}
        autoComplete={autoComplete}
        defaultValue={defaultValue}
        className="mp-input"
      />
    </Field>
  );
}

// One formatter for the whole page. Intl with an undefined locale resolves
// differently on the server and in the browser, which both desynchronises the
// rail from the totals and risks a hydration mismatch on the only number that
// matters.
function money(cents: number, currency: string): string {
  return formatMoney(cents, currency);
}
