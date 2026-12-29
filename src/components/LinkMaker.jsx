import { useEffect, useId, useRef, useState } from 'react'
import BrandIcon from './BrandIcon.jsx'
import Shot from './Shot.jsx'
import { checkoutDesigns, paymentMethods } from '../data/site.js'
import APP_URL, { signUpUrl } from '../lib/appUrl.js'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'NGN', 'KES', 'ZAR', 'BRL', 'MAD', 'AED']

const METHODS = paymentMethods.filter((m) => m.rail !== 'manual')

// Coins, questions and limits match platform/src/lib/link-draft.ts.
const COINS = [
  { id: 'USDC-Polygon', label: 'USDC on Polygon', looks: /^0x[0-9a-fA-F]{40}$/, starts: '0x' },
  { id: 'USDT-TRC20', label: 'USDT on Tron', looks: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, starts: 'T' },
  { id: 'BTC-Bitcoin', label: 'Bitcoin', looks: /^(bc1[0-9a-z]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/, starts: 'bc1, 1 or 3' },
]
const QUESTIONS = [
  { id: 'phone', label: 'Phone' },
  { id: 'country', label: 'Country' },
  { id: 'address1', label: 'Address' },
  { id: 'company', label: 'Company' },
  { id: 'note', label: 'Order note' },
]
const STARTER_METHODS = ['whatsapp', 'crypto', 'bank_transfer', 'western_union']
const STARTER_DESIGNS = ['Classic', 'Lite']
const ALSO = [
  ['Fraud screening', 'Risky orders are flagged with the reason.'],
  ['Unfinished orders', 'Buyers who leave get one reminder email.'],
  ['On your website', 'Paste a short code into WordPress or Shopify.'],
  ['Wallet balance', 'All your payout addresses added up in one place.'],
]
const STEPS = ['Create a payment link', 'Where should the money go?', 'How should we tell you?', 'How should your checkout look?']

const paysToWallet = (rail) => rail === 'onramppay' || rail.startsWith('op_')
const digits = (s) => s.replace(/\D/g, '').replace(/^00/, '')

function problemsWith(v, step) {
  const out = {}
  if (step === 0) {
    if (!v.title.trim()) out.title = 'Say what the payment is for.'
    if (!/^\d+([.,]\d{1,2})?$/.test(v.amount.trim()) || Number(v.amount.replace(',', '.')) <= 0)
      out.amount = 'Enter an amount, such as 49.00.'
    if (v.methods.length === 0) out.methods = 'Pick at least one payment method.'
  }
  if (step === 1) {
    const coin = COINS.find((c) => c.id === v.coin)
    if (v.address.trim() && !coin.looks.test(v.address.trim())) out.address = `That is not a ${coin.label} address. It starts with ${coin.starts}.`
    if (v.whatsapp.trim() && !/^[1-9]\d{7,14}$/.test(digits(v.whatsapp)))
      out.whatsapp = 'Enter the number with its country code, such as +212 600 000 000.'
  }
  if (step === 2) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) out.email = 'Enter the email that should get your order alerts.'
    if (v.telegram.trim() && !/^-?\d{4,20}$/.test(v.telegram.trim())) out.telegram = 'The chat ID is a number, such as 123456789.'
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
const dark = 'btn w-full bg-pine-900 !px-3 text-pure hover:bg-pine disabled:cursor-wait'
const textLink = 'rounded text-sm font-semibold underline underline-offset-4'

function Field({ label, optional, hint, error, children }) {
  const id = useId()
  const about = [error && `${id}-e`, hint && `${id}-h`].filter(Boolean).join(' ')
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="text-sm font-semibold text-[#0e241e]">
        {label}
        {optional ? <span className="ml-1.5 font-medium text-[#4a5f57]">optional</span> : null}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': about || undefined })}
      {error ? (
        <p id={`${id}-e`} className="mt-1.5 text-[13px] font-medium text-[#b3261e]">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={`${id}-h`} className="mt-1.5 text-[13px] leading-snug text-[#4a5f57]">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

const Tick = () => (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="absolute -right-1 -top-1 z-10 h-4 w-4">
    <circle cx="8" cy="8" r="8" fill="#0e3b30" />
    <path d="M4.6 8.3l2.2 2.2 4.6-4.8" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const Card = ({ children }) => <div className="mt-4 rounded-xl bg-pure p-4 text-[#0e241e]">{children}</div>

/**
 * A payment slip the visitor fills in, one short step at a time. The stub on
 * the right shows what each step gives them, then the way to keep the link.
 *
 * The link it makes is a demo: the app closes it after a few seconds and
 * nobody can pay on it. Payout and alert details stay in this browser. They
 * reach the app only if the visitor signs up, after "#" in the address, which
 * browsers never send to a server on their own.
 */
export default function LinkMaker() {
  const [v, setV] = useState({
    title: '', amount: '', currency: 'USD', methods: ['whatsapp', 'crypto', 'op_stripe', 'bank_transfer'],
    coin: '', address: '', whatsapp: '', email: '', telegram: '', design: 'Classic', fields: [],
  })
  const [step, setStep] = useState(0)
  const [errors, setErrors] = useState({})
  const form = useRef(null)
  const heading = useRef(null)
  const [ready, setReady] = useState(false)
  const [made, setMade] = useState(null) // { url, seconds, endsAt }
  const [left, setLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  // The form is usable before the script arrives, and browsers refill it on a
  // reload: start from what is already in the fields.
  useEffect(() => {
    const data = new FormData(form.current)
    const { title, amount, currency } = Object.fromEntries(data)
    setV((old) => ({ ...old, title, amount, currency, methods: data.getAll('methods') }))
    setReady(true)
  }, [])

  useEffect(() => {
    if (!made) return undefined
    const tick = () => setLeft(Math.max(0, Math.ceil((made.endsAt - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [made])

  const change = (key, value) => {
    setV((old) => ({ ...old, [key]: value }))
    setErrors((old) => ({ ...old, [key]: undefined, link: undefined }))
  }
  const set = (key) => (e) => change(key, e.target.value)
  const flip = (key, id) => change(key, v[key].includes(id) ? v[key].filter((x) => x !== id) : [id, ...v[key]])
  const go = (to) => {
    setErrors({})
    setStep(to)
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      const top = form.current?.getBoundingClientRect().top ?? 0
      if (top < 64) window.scrollBy({ top: top - 80 })
    })
  }

  const all = v.methods.length === METHODS.length
  const picked = v.methods.map((rail) => METHODS.find((m) => m.rail === rail)).filter(Boolean)
  const price = priceOf(v.amount || (v.title ? 0 : 49), v.currency)
  const title = v.title.trim() || 'Logo design'
  const coinId = v.coin || (v.methods.some(paysToWallet) ? 'USDC-Polygon' : 'USDT-TRC20')
  const coin = COINS.find((c) => c.id === coinId)
  const address = v.address.trim()
  const design = checkoutDesigns.find((d) => d.name === v.design)
  const pro = picked.some((m) => !STARTER_METHODS.includes(m.rail)) || !STARTER_DESIGNS.includes(v.design)
  const open = made && left > 0

  const shown = {
    title: v.title.trim(),
    amount: v.amount.trim(),
    currency: v.currency,
    methods: all ? [] : v.methods,
    design: v.design.toUpperCase(),
    fields: v.fields,
  }
  const mine = {
    ...(address ? { coin: coinId, address } : {}),
    whatsapp: v.methods.includes('whatsapp') ? v.whatsapp.trim() : '',
    email: v.email.trim(),
    telegram: v.telegram.trim(),
  }
  const keep = `${signUpUrl}?from=link#link=${encodeURIComponent(JSON.stringify({ ...shown, ...mine }))}`

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const found = step < 4 ? problemsWith({ ...v, coin: coinId }, step) : {}
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      const at = form.current?.elements.namedItem(first)
      ;(at?.focus ? at : at?.[0])?.focus()
      return
    }
    if (step < 3) {
      go(step + 1)
      return
    }
    setBusy(true)
    setCopied(false)
    try {
      const res = await fetch(`${APP_URL}/api/demo-link`, { method: 'POST', body: JSON.stringify(shown) })
      const json = await res.json()
      if (!res.ok || !json.url) throw new Error(json.error || '')
      setLeft(json.seconds)
      setMade({ url: json.url, seconds: json.seconds, endsAt: Date.now() + json.seconds * 1000 })
      go(4)
    } catch (error) {
      const known = error instanceof Error && !(error instanceof TypeError) && !(error instanceof SyntaxError) && error.message
      setErrors({ link: known || 'The link could not be made. Check your connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  const next = [
    'Create my preview',
    address || v.whatsapp.trim() ? 'Continue' : 'Skip for now',
    'Continue',
    busy ? 'Making your link…' : 'Open my 45-second link',
  ][step]

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      aria-labelledby="maker-title"
      className="relative grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-2xl bg-pure text-[#0e241e] sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)] lg:min-h-[34rem]"
    >
      <div className="p-5 sm:p-7">
        {step > 0 && step < 4 ? <p className="mb-1 text-[13px] font-medium text-[#4a5f57]">Step {step + 1} of 4</p> : null}
        <h2 id="maker-title" ref={heading} tabIndex={-1} className="text-xl font-extrabold outline-none">
          {step < 4 ? STEPS[step] : open ? 'Your payment link is open' : 'Your demo link has closed'}
        </h2>

        {step === 0 ? (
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

            <fieldset aria-describedby={errors.methods ? 'methods-e' : undefined}>
              <legend className="float-left text-sm font-semibold">
                Choose payment methods
                <span className="ml-1.5 font-medium text-[#4a5f57]">
                  {v.methods.length} of {METHODS.length}
                </span>
              </legend>
              <button type="button" onClick={() => change('methods', all ? [] : METHODS.map((m) => m.rail))} className={`float-right text-pine ${textLink}`}>
                {all ? 'Clear all' : 'Select all'}
              </button>
              <div className="clear-both grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1 pt-2 sm:grid-cols-[repeat(auto-fill,minmax(2.4rem,1fr))]">
                {METHODS.map((m) => {
                  const on = v.methods.includes(m.rail)
                  return (
                    <label
                      key={m.rail}
                      title={m.name}
                      className={`relative flex h-11 cursor-pointer items-center justify-center rounded-lg border-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine has-[:focus-visible]:ring-offset-1 ${
                        on ? 'border-pine bg-[#eaf2ee]' : 'border-transparent hover:border-[#b9c8c1]'
                      }`}
                    >
                      <input type="checkbox" name="methods" value={m.rail} checked={on} onChange={() => flip('methods', m.rail)} className="sr-only" />
                      <BrandIcon rail={m.rail} size={30} />
                      <span className="sr-only">{m.name}</span>
                      {on ? <Tick /> : null}
                    </label>
                  )
                })}
              </div>
              {errors.methods ? (
                <p id="methods-e" className="mt-1.5 text-[13px] font-medium text-[#b3261e]">
                  {errors.methods}
                </p>
              ) : null}
            </fieldset>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="mt-5 space-y-4">
            <Field label="Coin you want to receive">
              {(p) => (
                <select {...p} name="coin" value={coinId} onChange={set('coin')} className={field}>
                  {COINS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {v.methods.some(paysToWallet) && coinId !== 'USDC-Polygon' ? (
              <p className="text-[13px] leading-snug text-[#4a5f57]">
                {picked.find((m) => paysToWallet(m.rail)).name} pays out in USDC on Polygon. You can add that address later.
              </p>
            ) : null}
            <Field label="Your wallet address" optional error={errors.address} hint="The public address only. We never ask for a recovery phrase or private key.">
              {(p) => <input {...p} name="address" value={v.address} onChange={set('address')} maxLength={190} placeholder={`Starts with ${coin.starts}`} autoComplete="off" spellCheck={false} className={field} />}
            </Field>
            {v.methods.includes('whatsapp') ? (
              <Field label="WhatsApp number for buyers" optional error={errors.whatsapp}>
                {(p) => <input {...p} name="whatsapp" type="tel" value={v.whatsapp} onChange={set('whatsapp')} maxLength={24} placeholder="+212 600 000 000" autoComplete="tel" className={field} />}
              </Field>
            ) : null}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="mt-5 space-y-4">
            <Field label="Email for order alerts" error={errors.email} hint="It stays in your browser until you create your store.">
              {(p) => <input {...p} name="email" type="email" value={v.email} onChange={set('email')} maxLength={190} placeholder="you@example.com" autoComplete="email" className={field} />}
            </Field>
            <Field label="Telegram chat ID" optional error={errors.telegram} hint="Yours or a group’s. You connect your own bot after sign-up, in Notifications.">
              {(p) => <input {...p} name="telegram" value={v.telegram} onChange={set('telegram')} maxLength={21} placeholder="123456789" autoComplete="off" className={field} />}
            </Field>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="mt-5 space-y-5">
            <fieldset>
              <legend className="text-sm font-semibold">Design</legend>
              <div className="mt-2 grid grid-cols-3 gap-2.5">
                {checkoutDesigns.map((d) => {
                  const on = v.design === d.name
                  return (
                    <label key={d.name} className="relative cursor-pointer rounded-lg has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine has-[:focus-visible]:ring-offset-2">
                      <input type="radio" name="design" value={d.name} checked={on} onChange={set('design')} className="sr-only" />
                      <span className={`block aspect-[4/3] overflow-hidden rounded-lg border-2 ${on ? 'border-pine' : 'border-[#d5dfda] hover:border-[#8fa59b]'}`}>
                        <Shot name={`checkout-${d.name.toLowerCase()}`} alt="" sizes="130px" className="!h-full object-cover object-top" />
                      </span>
                      <span className="mt-1 block text-[13px] font-semibold leading-tight">{d.name}</span>
                      {STARTER_DESIGNS.includes(d.name) ? null : <span className="block text-[12px] leading-tight text-[#4a5f57]">Professional</span>}
                      {on ? <Tick /> : null}
                    </label>
                  )
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-sm font-semibold">
                Also ask buyers for <span className="font-medium text-[#4a5f57]">(name and email are always asked)</span>
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {QUESTIONS.map((q) => (
                  <label
                    key={q.id}
                    className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine ${
                      v.fields.includes(q.id) ? 'border-pine bg-pine text-pure' : 'border-[#b9c8c1] hover:border-pine'
                    }`}
                  >
                    <input type="checkbox" name="fields" value={q.id} checked={v.fields.includes(q.id)} onChange={() => flip('fields', q.id)} className="sr-only" />
                    {q.label}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="mt-4">
            {open ? (
              <>
                <p className="text-[15px]">
                  It closes in{' '}
                  <strong aria-live="off" className="tabular-nums">
                    {left} seconds
                  </strong>
                  . Open it to see what your customer would see.
                </p>
                <span aria-hidden="true" className="mt-3 block h-1.5 overflow-hidden rounded-full bg-[#d5dfda]">
                  <span className="block h-full rounded-full bg-pine" style={{ width: `${(left / made.seconds) * 100}%` }} />
                </span>
                <p className="mt-3 truncate rounded-lg border border-[#b9c8c1] px-3 py-2.5 text-[13px]">{made.url.replace(/^https?:\/\//, '')}</p>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <a href={`${made.url}#setup=${encodeURIComponent(JSON.stringify(mine))}`} target="_blank" rel="noreferrer" className="btn bg-pine-900 !px-2 text-pure hover:bg-pine">
                    Open link
                  </a>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(made.url).then(() => setCopied(true), () => {})}
                    className="btn border border-pine-900 !px-2 text-pine-900 hover:bg-[#eaf2ee]"
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-[15px]">Everything you set up is still here. Create your store to keep it, or open the demo again.</p>
                <button type="submit" disabled={busy} className="btn mt-3 border border-pine-900 !px-4 text-pine-900 hover:bg-[#eaf2ee] disabled:cursor-wait">
                  {busy ? 'Making your link…' : 'Open another 45-second link'}
                </button>
                {errors.link ? <p className="mt-2 text-[13px] font-medium text-[#b3261e]">{errors.link}</p> : null}
              </>
            )}
            <p className="mt-6 text-sm font-semibold">Your store also comes with</p>
            <dl className="mt-2 grid gap-x-5 gap-y-3 sm:grid-cols-2">
              {ALSO.map(([name, body]) => (
                <div key={name} className="border-t border-[#d5dfda] pt-2">
                  <dt className="text-sm font-semibold">{name}</dt>
                  <dd className="text-[13px] leading-snug text-[#4a5f57]">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </div>

      {/* the stub */}
      <div className="slip-stub relative flex min-w-0 flex-col bg-note p-5 text-pine-900 sm:p-6">
        {step === 0 ? (
          <>
            <p className="text-sm font-semibold">Mockup of what your customer sees</p>
            <Card>
              <p className="line-clamp-3 break-words text-[15px] font-semibold leading-snug">{title}</p>
              <p className="wide mt-1 break-words text-[1.7rem] font-extrabold leading-tight tabular-nums">{price}</p>
              <ul className="mt-3 min-h-[8.6rem] space-y-1.5">
                {picked.slice(0, 3).map((m, i) => (
                  <li key={m.rail} className={`flex items-center gap-2.5 rounded-lg border px-2 py-1.5 text-[13px] font-semibold leading-tight ${i === 0 ? 'border-pine bg-[#eaf2ee]' : 'border-[#d5dfda]'}`}>
                    <BrandIcon rail={m.rail} size={26} />
                    <span className="min-w-0 break-words">{m.name}</span>
                  </li>
                ))}
              </ul>
              <p aria-live="polite" className="min-h-[1.2rem] text-[13px] text-[#4a5f57]">
                {picked.length === 0 ? 'No method picked yet' : picked.length > 3 ? `and ${picked.length - 3} more` : ''}
              </p>
              <p className="mt-3 break-words rounded-lg border border-dashed border-pine px-2 py-2 text-center text-sm font-semibold text-pine">Pay {price}</p>
            </Card>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <p className="text-sm font-semibold">Payments go straight to you</p>
            <Card>
              <p className="text-[13px] text-[#4a5f57]">Example payment</p>
              <p className="wide mt-1 break-words text-[1.5rem] font-extrabold leading-tight tabular-nums">+{price}</p>
              <p className="mt-3 border-t border-[#d5dfda] pt-3 text-[13px] font-semibold">{coin.label}</p>
              <p className="break-all text-[13px] text-[#4a5f57]">{address ? `${address.slice(0, 8)}…${address.slice(-6)}` : 'Your wallet'}</p>
            </Card>
            <p className="mt-4 text-[13px] leading-snug">We never hold your money or take a cut. Crypto payments are checked on the blockchain, then the order is marked paid.</p>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <p className="text-sm font-semibold">Example of an order alert</p>
            <Card>
              <p className="text-sm font-bold">New order, {price}</p>
              <p className="mt-1 break-words text-[13px] text-[#4a5f57]">{title}</p>
              {picked[0] ? <p className="mt-1 text-[13px] text-[#4a5f57]">Paying with {picked[0].name}</p> : null}
              <p className="mt-3 break-words border-t border-[#d5dfda] pt-2 text-[13px]">
                To {v.email.trim() || 'your email'}
                {v.telegram.trim() ? ' and Telegram' : ''}
              </p>
            </Card>
            <p className="mt-4 text-[13px] leading-snug">You hear about every order and every payment to check, wherever you are.</p>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <p className="text-sm font-semibold">{design.name}</p>
            <div className="mt-3 aspect-[4/3] overflow-hidden rounded-xl border-2 border-pine-900">
              <Shot key={design.name} name={`checkout-${design.name.toLowerCase()}`} alt={`The ${design.name} checkout design`} sizes="240px" className="!h-full object-cover object-top" />
            </div>
            <p className="mt-3 text-[13px] leading-snug">{design.blurb}</p>
            <p className="mt-3 text-[13px] leading-snug">Colours, logo and your own questions can be changed any time in your dashboard.</p>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <p className="text-sm font-semibold">Keep this link</p>
            <Card>
              <p className="text-[13px] text-[#4a5f57]">What you picked fits</p>
              <p className="mt-0.5 text-lg font-extrabold">{pro ? 'Professional' : 'Starter'}</p>
              <p className="wide text-[1.5rem] font-extrabold leading-tight">
                {pro ? '$11' : '$4.90'}
                <span className="text-[13px] font-medium text-[#4a5f57]"> a month</span>
              </p>
              <p className="mt-2 text-[13px] leading-snug text-[#4a5f57]">No fee per sale. 14-day money-back guarantee.</p>
            </Card>
            <p className="mt-4 text-[13px] leading-snug">Your title, price, methods, design and payout details move to your store. Your link takes payments once your plan starts.</p>
          </>
        ) : null}

        <div className="mt-5 sm:mt-auto sm:pt-5">
          {step < 4 ? (
            <>
              {/* Off until the script is here: the browser would otherwise put the
                  details in the page address and reload. */}
              <button type="submit" disabled={!ready || busy} className={dark}>
                {next}
              </button>
              {errors.link ? (
                <p role="alert" className="mt-2 text-[13px] font-semibold">
                  {errors.link}
                </p>
              ) : null}
              {step === 0 ? <p className="mt-3 text-[13px] leading-snug">Free, with no account. Your demo link stays open for 45 seconds.</p> : null}
            </>
          ) : (
            <a href={keep} className={dark}>
              Keep my payment link
            </a>
          )}
          {step > 0 ? (
            <button type="button" onClick={() => go(step === 4 ? 0 : step - 1)} className={`mt-3 ${textLink}`}>
              {step === 4 ? 'Change something' : 'Back'}
            </button>
          ) : null}
        </div>
      </div>
    </form>
  )
}
