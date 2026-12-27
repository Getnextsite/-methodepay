import { useEffect, useId, useRef, useState } from 'react'
import BrandIcon from './BrandIcon.jsx'
import { signUpUrl } from '../lib/appUrl.js'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'NGN', 'KES', 'ZAR', 'BRL', 'MAD', 'AED']

// The same three the sign-up page accepts (platform/src/lib/link-draft.ts).
const COINS = [
  { id: 'USDT-TRC20', label: 'USDT on Tron', looks: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, starts: 'T' },
  { id: 'USDC-Polygon', label: 'USDC on Polygon', looks: /^0x[0-9a-fA-F]{40}$/, starts: '0x' },
  { id: 'BTC-Bitcoin', label: 'Bitcoin', looks: /^(bc1[0-9a-z]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/, starts: 'bc1, 1 or 3' },
]

function problemsWith(v) {
  const out = {}
  if (!v.title.trim()) out.title = 'Say what the payment is for.'
  if (!/^\d+([.,]\d{1,2})?$/.test(v.amount.trim()) || Number(v.amount.replace(',', '.')) <= 0)
    out.amount = 'Enter an amount, such as 49.00.'
  if (v.method === 'whatsapp') {
    if (!/^[1-9]\d{7,14}$/.test(v.phone.replace(/\D/g, '').replace(/^00/, '')))
      out.phone = 'Enter the number with its country code, such as +212 600 000 000.'
  } else {
    const coin = COINS.find((c) => c.id === v.coin)
    if (!coin.looks.test(v.address.trim())) out.address = `Paste your ${coin.label} address. It starts with ${coin.starts}.`
  }
  return out
}

function priceOf(amount, currency) {
  const n = Number(String(amount).replace(',', '.'))
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(
    Number.isFinite(n) && n > 0 ? n : 0,
  )
}

const field =
  'mt-1.5 block h-[46px] w-full rounded-lg border border-[#b9c8c1] bg-pure px-3.5 py-2.5 text-[15px] text-[#0e241e] placeholder:text-[#6b7f77] focus-visible:border-pine focus-visible:ring-pine focus-visible:ring-offset-0'

function Field({ label, error, children }) {
  const id = useId()
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="text-sm font-semibold text-[#0e241e]">
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-e` : undefined })}
      {error ? (
        <p id={`${id}-e`} className="mt-1.5 text-[13px] font-medium text-[#b3261e]">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/**
 * A payment slip the visitor fills in. The left part is the form, the stub is
 * what the buyer will see. The details travel to the sign-up page after "#",
 * which browsers never send to a server; the link becomes real when the store
 * is created there.
 */
export default function LinkMaker() {
  const [v, setV] = useState({ title: '', amount: '', currency: 'USD', method: 'whatsapp', phone: '', coin: 'USDT-TRC20', address: '' })
  const [errors, setErrors] = useState({})
  const form = useRef(null)
  const [ready, setReady] = useState(false)

  // The form is usable before the script arrives, and browsers refill it on a
  // reload: start from what is already in the fields.
  useEffect(() => {
    const typed = Object.fromEntries(new FormData(form.current))
    setV((old) => ({ ...old, ...typed }))
    setReady(true)
  }, [])

  const set = (key) => (e) => {
    const value = e.target.value
    setV((old) => ({ ...old, [key]: value }))
    if (errors[key]) setErrors((old) => ({ ...old, [key]: undefined }))
  }

  const submit = (e) => {
    e.preventDefault()
    const found = problemsWith(v)
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      form.current?.elements.namedItem(first)?.focus()
      return
    }
    const chat = v.method === 'whatsapp'
    const draft = {
      title: v.title.trim(),
      amount: v.amount.trim(),
      currency: v.currency,
      method: v.method,
      ...(chat ? { to: v.phone.trim() } : { coin: v.coin, to: v.address.trim() }),
    }
    window.location.assign(`${signUpUrl}?from=link#link=${encodeURIComponent(JSON.stringify(draft))}`)
  }

  const chat = v.method === 'whatsapp'
  const coin = COINS.find((c) => c.id === v.coin)

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      aria-labelledby="maker-title"
      className="relative grid overflow-hidden rounded-2xl bg-pure text-[#0e241e] sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]"
    >
      <div className="p-5 sm:p-7">
        <h2 id="maker-title" className="text-xl font-extrabold">
          Create a payment link
        </h2>

        <div className="mt-5 space-y-4">
          <Field label="What is it for?" error={errors.title}>
            {(p) => <input {...p} name="title" value={v.title} onChange={set('title')} maxLength={120} placeholder="Logo design" autoComplete="off" className={field} />}
          </Field>

          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
            <Field label="Amount" error={errors.amount}>
              {(p) => <input {...p} name="amount" value={v.amount} onChange={set('amount')} inputMode="decimal" maxLength={12} placeholder="49.00" autoComplete="off" className={field} />}
            </Field>
            <Field label="Currency">
              {(p) => (
                <select {...p} name="currency" value={v.currency} onChange={set('currency')} className={field}>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <fieldset>
            <legend className="text-sm font-semibold">How do you want to be paid?</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2.5">
              {[
                { id: 'whatsapp', label: 'WhatsApp' },
                { id: 'crypto', label: 'Crypto' },
              ].map((m) => (
                <label
                  key={m.id}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[15px] font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine ${
                    v.method === m.id ? 'border-pine bg-[#eaf2ee]' : 'border-[#b9c8c1] hover:border-pine'
                  }`}
                >
                  <input type="radio" name="method" value={m.id} checked={v.method === m.id} onChange={set('method')} className="sr-only" />
                  <BrandIcon rail={m.id} size={24} />
                  {m.label}
                </label>
              ))}
            </div>
          </fieldset>

          {chat ? (
            <Field label="Your WhatsApp number" error={errors.phone}>
              {(p) => <input {...p} name="phone" type="tel" value={v.phone} onChange={set('phone')} maxLength={24} placeholder="+212 600 000 000" autoComplete="tel" className={field} />}
            </Field>
          ) : (
            <>
              <Field label="Coin">
                {(p) => (
                  <select {...p} name="coin" value={v.coin} onChange={set('coin')} className={field}>
                    {COINS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Your public address" error={errors.address}>
                {(p) => <input {...p} name="address" value={v.address} onChange={set('address')} maxLength={190} placeholder={`Starts with ${coin.starts}`} autoComplete="off" spellCheck={false} className={field} />}
              </Field>
            </>
          )}
        </div>
      </div>

      {/* the stub */}
      <div className="slip-stub relative flex flex-col bg-note p-5 text-pine-900 sm:p-6">
        <p className="text-sm font-semibold">Your customer sees</p>
        <p className="mt-4 line-clamp-3 break-words text-[17px] font-bold leading-snug sm:mt-6">{v.title.trim() || 'Logo design'}</p>
        <p aria-live="polite" className="wide mt-1 break-words text-[2rem] font-extrabold leading-tight tabular-nums">
          {priceOf(v.amount || (v.title ? 0 : 49), v.currency)}
        </p>
        <p className="mt-4 flex items-center gap-2.5 border-t border-pine-900/25 pt-4 text-sm font-semibold">
          <BrandIcon rail={v.method} size={24} />
          {chat ? 'Pay through WhatsApp' : `Pay with ${coin.label}`}
        </p>
        <div className="mt-6 sm:mt-auto sm:pt-6">
          {/* Off until the script is here: the browser would otherwise put the
              details in the page address and reload. */}
          <button type="submit" disabled={!ready} className="btn w-full bg-pine-900 !px-3 text-pure hover:bg-pine disabled:cursor-wait">
            Create my link
          </button>
          <p className="mt-3 text-[13px] leading-snug">
            Next, choose an email and password to open your link with all 33 payment methods. Choose a plan to start receiving money.
          </p>
        </div>
      </div>
    </form>
  )
}
