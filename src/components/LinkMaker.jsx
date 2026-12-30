import { useEffect, useId, useRef, useState } from 'react'
import BrandIcon from './BrandIcon.jsx'
import Shot from './Shot.jsx'
import { checkoutDesigns, paymentMethods } from '../data/site.js'
import APP_URL from '../lib/appUrl.js'
import { planFor, priceText as priceOf, pricingUrl } from '../lib/draft.js'
import shrinkPhoto from '../lib/photo.js'
import MiniCheckout, { THEMES } from './MiniCheckout.jsx'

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
const STARTER_DESIGNS = ['Classic', 'Lite']
const ALSO = [
  ['Fraud screening', 'Risky orders are flagged with the reason.'],
  ['Unfinished orders', 'Buyers who leave get one reminder email.'],
  ['On your website', 'Paste a short code into WordPress or Shopify.'],
  ['Wallet balance', 'All your payout addresses added up in one place.'],
]
const ASKING = [
  ['', 'No'],
  ['optional', 'Optional'],
  ['required', 'Required'],
]
const KINDS = [
  ['text', 'Short answer'],
  ['textarea', 'Long answer'],
  ['radio', 'Pick one'],
  ['checkbox', 'Tick box'],
]
const ACCENTS = ['#00ffa3', '#0b7a55', '#2563eb', '#7c3aed', '#e11d48', '#f59e0b']
const MAX_QUESTIONS = 5
const STEPS = ['Create a payment link', 'Show your product', 'Where should payments and alerts go?', 'How should your checkout look?', 'What should buyers fill in?']
const DONE = STEPS.length
const choices = (q) => [...new Set(q.options.split(',').map((o) => o.trim().slice(0, 100)).filter(Boolean))].slice(0, 10)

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
  if (step === 2) {
    const coin = COINS.find((c) => c.id === v.coin)
    if (v.address.trim() && !coin.looks.test(v.address.trim())) out.address = `That is not a ${coin.label} address. It starts with ${coin.starts}.`
    if (v.whatsapp.trim() && !/^[1-9]\d{7,14}$/.test(digits(v.whatsapp)))
      out.whatsapp = 'Enter the number with its country code, such as +212 600 000 000.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) out.email = 'Enter the email that should get your order alerts.'
    if (v.telegram.trim() && !/^-?\d{4,20}$/.test(v.telegram.trim())) out.telegram = 'The chat ID is a number, such as 123456789.'
  }
  if (step === 4) {
    const seen = new Set()
    v.questions.forEach((q, i) => {
      const label = q.label.trim().toLowerCase()
      if (!label) out[`q${i}`] = 'Write the question, or remove it.'
      else if (seen.has(label)) out[`q${i}`] = 'You already ask this.'
      else if (q.type === 'radio' && choices(q).length < 2) out[`q${i}`] = 'Add at least two choices, with commas between them.'
      seen.add(label)
    })
  }
  return out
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
    coin: '', address: '', whatsapp: '', email: '', telegram: '',
    image: '', description: '', design: 'Classic', theme: 'dark', accent: '', heading: '', asks: {}, questions: [],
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
  const open = made && left > 0

  const shown = {
    title: v.title.trim(),
    amount: v.amount.trim(),
    currency: v.currency,
    methods: all ? [] : v.methods,
    design: v.design.toUpperCase(),
    fields: QUESTIONS.filter((q) => v.asks[q.id] === 'required').map((q) => q.id),
    optional: QUESTIONS.filter((q) => v.asks[q.id] === 'optional').map((q) => q.id),
    questions: v.questions.map((q) => ({ label: q.label.trim(), type: q.type, required: q.required, options: q.type === 'radio' ? choices(q) : [] })),
    description: v.description.trim(),
    theme: v.theme,
    accent: v.accent,
    heading: v.heading.trim(),
  }
  const pro = planFor(shown) === 'professional'
  const mine = {
    ...(v.image ? { image: v.image } : {}),
    ...(address ? { coin: coinId, address } : {}),
    whatsapp: v.methods.includes('whatsapp') ? v.whatsapp.trim() : '',
    email: v.email.trim(),
    telegram: v.telegram.trim(),
  }
  const keep = pricingUrl({ ...shown, ...mine })
  const asked = [
    { label: 'Name', required: true },
    { label: 'Email', required: true },
    ...QUESTIONS.filter((q) => v.asks[q.id]).map((q) => ({ label: q.label, required: v.asks[q.id] === 'required' })),
    ...v.questions.filter((q) => q.label.trim()).map((q) => ({ label: q.label, required: q.required })),
  ]
  const mini = { theme: v.theme, accent: v.accent, heading: v.heading.trim(), title, price, image: v.image, description: v.description.trim() }

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      change('image', await shrinkPhoto(file))
    } catch {
      setErrors({ image: 'That photo could not be read. Try a JPG or PNG.' })
    }
  }
  const setQuestion = (i, patch) => {
    change('questions', v.questions.map((q, n) => (n === i ? { ...q, ...patch } : q)))
    setErrors({})
  }

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const found = step < DONE ? problemsWith({ ...v, coin: coinId }, step) : {}
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      const at = form.current?.elements.namedItem(first)
      ;(at?.focus ? at : at?.[0])?.focus()
      return
    }
    if (step < DONE - 1) {
      go(step + 1)
      return
    }
    setBusy(true)
    setCopied(false)
    try {
      const res = await fetch(`${APP_URL}/api/demo-link`, { method: 'POST', body: JSON.stringify({ ...shown, photo: Boolean(v.image) }) })
      const json = await res.json()
      if (!res.ok || !json.url) throw new Error(json.error || '')
      setLeft(json.seconds)
      setMade({ url: json.url, seconds: json.seconds, endsAt: Date.now() + json.seconds * 1000 })
      go(DONE)
    } catch (error) {
      const known = error instanceof Error && !(error instanceof TypeError) && !(error instanceof SyntaxError) && error.message
      setErrors({ link: known || 'The link could not be made. Check your connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  const next = [
    'Create my preview',
    v.image || v.description.trim() ? 'Continue' : 'Skip for now',
    'Continue',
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
        {step > 0 && step < DONE ? <p className="mb-1 text-[13px] font-medium text-[#4a5f57]">Step {step + 1} of {DONE}</p> : null}
        <h2 id="maker-title" ref={heading} tabIndex={-1} className="text-xl font-extrabold outline-none">
          {step < DONE ? STEPS[step] : open ? 'Your payment link is open' : 'Your demo link has closed'}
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
            <div>
              <p className="text-sm font-semibold">
                Photo <span className="ml-0.5 font-medium text-[#4a5f57]">optional</span>
              </p>
              <label className="mt-1.5 flex min-h-[9.5rem] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-[#8fa59b] bg-[#f5f8f6] text-center hover:border-pine has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine">
                <input type="file" name="photo" accept="image/*" onChange={pickPhoto} className="sr-only" />
                {v.image ? (
                  <img src={v.image} alt="Your product" className="h-44 w-full object-contain" />
                ) : (
                  <span className="px-4 text-sm">
                    <span className="block font-semibold underline underline-offset-4">Upload a photo of your product</span>
                    <span className="mt-1 block text-[13px] text-[#4a5f57]">JPG or PNG. We make it smaller for you.</span>
                  </span>
                )}
              </label>
              {v.image ? (
                <button type="button" onClick={() => change('image', '')} className={`mt-2 text-pine ${textLink}`}>
                  Remove photo
                </button>
              ) : null}
              {errors.image ? <p role="alert" className="mt-1.5 text-[13px] font-medium text-[#b3261e]">{errors.image}</p> : null}
            </div>
            <Field label="Description" optional>
              {(p) => (
                <textarea {...p} name="description" value={v.description} onChange={set('description')} maxLength={500} rows={4} placeholder="Three logo ideas in five days, with two rounds of changes." className={`${field} !h-auto`} />
              )}
            </Field>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-x-3 gap-y-4 sm:grid-cols-2">
            <Field label="Coin you receive">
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
            {v.methods.includes('whatsapp') ? (
              <Field label="WhatsApp number" optional error={errors.whatsapp}>
                {(p) => <input {...p} name="whatsapp" type="tel" value={v.whatsapp} onChange={set('whatsapp')} maxLength={24} placeholder="+212 600 000 000" autoComplete="tel" className={field} />}
              </Field>
            ) : null}
            <div className="sm:col-span-2">
              <Field
                label="Your wallet address"
                optional
                error={errors.address}
                hint={`The public address only. We never ask for a recovery phrase or private key.${
                  v.methods.some(paysToWallet) && coinId !== 'USDC-Polygon' ? ` ${picked.find((m) => paysToWallet(m.rail)).name} pays out in USDC on Polygon: you can add that address later.` : ''
                }`}
              >
                {(p) => <input {...p} name="address" value={v.address} onChange={set('address')} maxLength={190} placeholder={`Starts with ${coin.starts}`} autoComplete="off" spellCheck={false} className={field} />}
              </Field>
            </div>
            <Field label="Email for order alerts" error={errors.email}>
              {(p) => <input {...p} name="email" type="email" value={v.email} onChange={set('email')} maxLength={190} placeholder="you@example.com" autoComplete="email" className={field} />}
            </Field>
            <Field label="Telegram chat ID" optional error={errors.telegram}>
              {(p) => <input {...p} name="telegram" value={v.telegram} onChange={set('telegram')} maxLength={21} placeholder="123456789" autoComplete="off" className={field} />}
            </Field>
            <p className="text-[13px] leading-snug text-[#4a5f57] sm:col-span-2">
              These details stay in your browser until you create your store. You connect your own Telegram bot after sign-up.
            </p>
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
            <div className="grid grid-cols-[minmax(0,1fr)] gap-x-3 gap-y-4 sm:grid-cols-[auto_minmax(0,1fr)]">
              <fieldset>
                <legend className="text-sm font-semibold">Background</legend>
                <div className="mt-1.5 flex h-[46px] rounded-lg border border-[#b9c8c1] p-1">
                  {['dark', 'light'].map((name) => (
                    <label key={name} className={`flex flex-1 cursor-pointer items-center justify-center rounded-md px-4 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine ${v.theme === name ? 'bg-pine text-pure' : ''}`}>
                      <input type="radio" name="theme" value={name} checked={v.theme === name} onChange={set('theme')} className="sr-only" />
                      {name === 'dark' ? 'Dark' : 'Light'}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="min-w-0">
                <legend className="text-sm font-semibold">Button colour</legend>
                <div className="mt-1.5 flex h-[46px] items-center gap-1.5">
                  {ACCENTS.map((colour) => {
                    const on = (v.accent || THEMES[v.theme].accent) === colour
                    return (
                      <label key={colour} title={colour} className="relative h-8 w-8 shrink-0 cursor-pointer rounded-full sm:h-7 sm:w-7 border border-[#8fa59b] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine has-[:focus-visible]:ring-offset-2" style={{ background: colour }}>
                        <input type="radio" name="accent" value={colour} checked={on} onChange={set('accent')} className="sr-only" />
                        <span className="sr-only">{colour}</span>
                        {on ? <Tick /> : null}
                      </label>
                    )
                  })}
                  <input type="color" aria-label="Your own colour" title="Your own colour" value={v.accent || THEMES[v.theme].accent} onChange={set('accent')} className="h-8 w-9 shrink-0 cursor-pointer rounded border sm:h-7 sm:w-8 border-[#8fa59b] bg-pure p-0.5" />
                </div>
              </fieldset>
            </div>
            <Field label="Heading on your checkout" optional>
              {(p) => <input {...p} name="heading" value={v.heading} onChange={set('heading')} maxLength={80} placeholder="Complete your order" autoComplete="off" className={field} />}
            </Field>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="mt-3">
            <p className="text-[13px] text-[#4a5f57]">Name and email are always asked.</p>
            <div className="mt-3 divide-y divide-[#d5dfda] border-y border-[#d5dfda]">
              {QUESTIONS.map((q) => (
                <fieldset key={q.id} className="py-1.5">
                  <legend className="float-left pt-1.5 text-sm font-semibold">{q.label}</legend>
                  <div className="float-right flex gap-1">
                    {ASKING.map(([value, label]) => {
                      const on = (v.asks[q.id] ?? '') === value
                      return (
                        <label key={value} className={`cursor-pointer rounded-md px-2.5 py-1.5 text-[13px] font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine ${on ? 'bg-pine text-pure' : 'text-[#4a5f57] hover:bg-[#eaf2ee]'}`}>
                          <input type="radio" name={`ask-${q.id}`} value={value} checked={on} onChange={() => change('asks', { ...v.asks, [q.id]: value })} className="sr-only" />
                          {label}
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
            <p className="mt-5 text-sm font-semibold">Your own questions</p>
            <ul className="space-y-3">
              {v.questions.map((q, i) => (
                <li key={q.id} className="mt-2 rounded-lg border border-[#b9c8c1] p-3">
                  <input name={`q${i}`} aria-label={`Question ${i + 1}`} aria-invalid={errors[`q${i}`] ? true : undefined} value={q.label} onChange={(e) => setQuestion(i, { label: e.target.value })} maxLength={120} placeholder="What name goes on the logo?" autoComplete="off" className={`${field} !mt-0`} />
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <select aria-label={`Kind of answer ${i + 1}`} value={q.type} onChange={(e) => setQuestion(i, { type: e.target.value })} className={`${field} !mt-0 !h-10 !w-auto !py-1.5 text-sm`}>
                      {KINDS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <input type="checkbox" checked={q.required} onChange={(e) => setQuestion(i, { required: e.target.checked })} className="h-4 w-4 accent-[#0e3b30]" />
                      Required
                    </label>
                    <button type="button" onClick={() => change('questions', v.questions.filter((_, n) => n !== i))} className={`ml-auto text-pine ${textLink}`}>
                      Remove
                    </button>
                  </div>
                  {q.type === 'radio' ? (
                    <input aria-label={`Choices for question ${i + 1}`} value={q.options} onChange={(e) => setQuestion(i, { options: e.target.value })} maxLength={400} placeholder="Choices, such as Small, Medium, Large" autoComplete="off" className={`${field} !mt-2`} />
                  ) : null}
                  {errors[`q${i}`] ? <p role="alert" className="mt-1.5 text-[13px] font-medium text-[#b3261e]">{errors[`q${i}`]}</p> : null}
                </li>
              ))}
            </ul>
            {v.questions.length < MAX_QUESTIONS ? (
              <button type="button" onClick={() => change('questions', [...v.questions, { id: Date.now(), label: '', type: 'text', required: false, options: '' }])} className="btn mt-2.5 border border-pine-900 !px-4 !py-2 text-pine-900 hover:bg-[#eaf2ee]">
                Add a question
              </button>
            ) : (
              <p className="mt-2 text-[13px] text-[#4a5f57]">You can add more in your dashboard.</p>
            )}
          </div>
        ) : null}

        {step === DONE ? (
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
                <p className="text-[15px]">Everything you set up is still here. Choose a plan to keep your link active, or open the demo again.</p>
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

        {step === 1 || step === 3 || step === 4 ? (
          <>
            <p className="text-sm font-semibold">{step === 3 ? `Your colours on ${design.name}` : 'Mockup of your checkout'}</p>
            <MiniCheckout {...mini} asks={step === 4 ? asked : []} />
            <p className="mt-3 text-[13px] leading-snug">
              {step === 1 ? 'A photo helps buyers see they are in the right place.' : step === 3 ? design.blurb : 'Answers arrive with every order, in your dashboard and your alerts.'}
            </p>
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
              {address ? (
                <p className="mt-2 break-all text-[13px]">
                  Paid to {address.slice(0, 8)}…{address.slice(-6)}
                </p>
              ) : null}
            </Card>
            <p className="mt-4 text-[13px] leading-snug">Payments go straight to you. We never hold your money or take a cut, and crypto payments are checked on the blockchain.</p>
          </>
        ) : null}

        {step === DONE ? (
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
            <p className="mt-4 text-[13px] leading-snug">Your product, methods, design and form move to your store. Your link takes payments as soon as your plan is paid.</p>
          </>
        ) : null}

        <div className="mt-5 sm:mt-auto sm:pt-5">
          {step < DONE ? (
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
              Keep my link active
            </a>
          )}
          {step > 0 ? (
            <button type="button" onClick={() => go(step === DONE ? 0 : step - 1)} className={`mt-3 ${textLink}`}>
              {step === DONE ? 'Change something' : 'Back'}
            </button>
          ) : null}
        </div>
      </div>
    </form>
  )
}
