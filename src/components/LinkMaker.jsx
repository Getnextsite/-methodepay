import { useEffect, useId, useRef, useState } from 'react'
import BrandIcon from './BrandIcon.jsx'
import { paymentMethods } from '../data/site.js'
import APP_URL, { signUpUrl } from '../lib/appUrl.js'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'NGN', 'KES', 'ZAR', 'BRL', 'MAD', 'AED']

const METHODS = paymentMethods.filter((m) => m.rail !== 'manual')

function problemsWith(v) {
  const out = {}
  if (!v.title.trim()) out.title = 'Say what the payment is for.'
  if (!/^\d+([.,]\d{1,2})?$/.test(v.amount.trim()) || Number(v.amount.replace(',', '.')) <= 0)
    out.amount = 'Enter an amount, such as 49.00.'
  if (v.methods.length === 0) out.methods = 'Pick at least one payment method.'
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
 * a mockup of what the buyer will see and, once made, the link itself. That
 * link is a demo: the app closes it after 30 seconds and nobody can pay on it.
 * No payment details are asked for here. To keep the link, the same details
 * travel to the sign-up page after "#", which browsers never send to a server.
 */
export default function LinkMaker() {
  const [v, setV] = useState({ title: '', amount: '', currency: 'USD', methods: ['whatsapp', 'crypto', 'op_stripe', 'bank_transfer'] })
  const [errors, setErrors] = useState({})
  const form = useRef(null)
  const [ready, setReady] = useState(false)
  const [made, setMade] = useState(null) // { url, endsAt }
  const [left, setLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  // The form is usable before the script arrives, and browsers refill it on a
  // reload: start from what is already in the fields.
  useEffect(() => {
    const data = new FormData(form.current)
    const { title, amount, currency } = Object.fromEntries(data)
    setV({ title, amount, currency, methods: data.getAll('methods') })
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
    setMade(null)
    setV((old) => ({ ...old, [key]: value }))
    setErrors((old) => ({ ...old, [key]: undefined, link: undefined }))
  }
  const set = (key) => (e) => change(key, e.target.value)
  // The latest pick comes first, so the mockup always shows it.
  const toggle = (rail) => change('methods', v.methods.includes(rail) ? v.methods.filter((m) => m !== rail) : [rail, ...v.methods])
  const all = v.methods.length === METHODS.length

  const draft = {
    title: v.title.trim(),
    amount: v.amount.trim(),
    currency: v.currency,
    method: 'any',
    methods: all ? [] : v.methods,
  }
  const keep = `${signUpUrl}?from=link#link=${encodeURIComponent(JSON.stringify(draft))}`

  const submit = async (e) => {
    e.preventDefault()
    const found = problemsWith(v)
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      const at = form.current?.elements.namedItem(first)
      ;(at?.focus ? at : at?.[0])?.focus()
      return
    }
    if (busy) return
    setBusy(true)
    setCopied(false)
    try {
      const res = await fetch(`${APP_URL}/api/demo-link`, { method: 'POST', body: JSON.stringify(draft) })
      const json = await res.json()
      if (!res.ok || !json.url) throw new Error(json.error || '')
      setLeft(json.seconds)
      setMade({ url: json.url, endsAt: Date.now() + json.seconds * 1000 })
    } catch (error) {
      const known = error instanceof Error && !(error instanceof TypeError) && !(error instanceof SyntaxError) && error.message
      setErrors({ link: known || 'The link could not be made. Check your connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  const price = priceOf(v.amount || (v.title ? 0 : 49), v.currency)
  const picked = v.methods.map((rail) => METHODS.find((m) => m.rail === rail)).filter(Boolean)
  const open = made && left > 0

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      aria-labelledby="maker-title"
      className="relative grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-2xl bg-pure text-[#0e241e] sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]"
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

          <fieldset aria-describedby={errors.methods ? 'methods-e' : undefined}>
            <legend className="float-left text-sm font-semibold">
              Choose payment methods
              <span className="ml-1.5 font-medium text-[#4a5f57]">
                {v.methods.length} of {METHODS.length}
              </span>
            </legend>
            <button
              type="button"
              onClick={() => change('methods', all ? [] : METHODS.map((m) => m.rail))}
              className="float-right rounded text-sm font-semibold text-pine underline underline-offset-4"
            >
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
                    <input type="checkbox" name="methods" value={m.rail} checked={on} onChange={() => toggle(m.rail)} className="sr-only" />
                    <BrandIcon rail={m.rail} size={30} />
                    <span className="sr-only">{m.name}</span>
                    {on ? (
                      <svg aria-hidden="true" viewBox="0 0 16 16" className="absolute -right-1 -top-1 h-4 w-4">
                        <circle cx="8" cy="8" r="8" fill="#0e3b30" />
                        <path d="M4.6 8.3l2.2 2.2 4.6-4.8" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : null}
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
      </div>

      {/* the stub */}
      <div className="slip-stub relative flex min-w-0 flex-col bg-note p-5 text-pine-900 sm:p-6">
        <p className="text-sm font-semibold">Mockup of what your customer sees</p>
        <div className="mt-4 rounded-xl bg-pure p-4 text-[#0e241e]">
          <p className="line-clamp-3 break-words text-[15px] font-semibold leading-snug">{v.title.trim() || 'Logo design'}</p>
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
        </div>
        <div className="mt-5 sm:mt-auto sm:pt-5" aria-live="polite">
          {made ? (
            <>
              <p className="text-[15px] font-bold">
                {open ? (
                  <>
                    Your link is open for <span aria-live="off" className="tabular-nums">{left} s</span>
                  </>
                ) : (
                  'Your 30-second link has closed'
                )}
              </p>
              {open ? (
                <>
                  <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-pine-900/20">
                    <span className="block h-full rounded-full bg-pine-900" style={{ width: `${(left / 30) * 100}%` }} />
                  </span>
                  <p className="mt-2 truncate text-[13px]">{made.url.replace(/^https?:\/\//, '')}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <a href={made.url} target="_blank" rel="noreferrer" className="btn bg-pine-900 !px-2 text-pure hover:bg-pine">
                      Open link
                    </a>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(made.url).then(() => setCopied(true), () => {})}
                      className="btn border border-pine-900 !px-2 text-pine-900 hover:bg-pine-900/10"
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <a href={keep} className="mt-3 inline-block rounded text-sm font-semibold underline underline-offset-4">
                    Get a permanent link
                  </a>
                </>
              ) : (
                <>
                  <a href={keep} className="btn mt-3 w-full bg-pine-900 !px-3 text-pure hover:bg-pine">
                    Get a permanent link
                  </a>
                  <button type="submit" className="mt-3 rounded text-sm font-semibold underline underline-offset-4">
                    Make another 30-second link
                  </button>
                </>
              )}
              <p className="mt-2 text-[13px] leading-snug">A permanent link that takes payments needs a plan.</p>
            </>
          ) : (
            <>
              {/* Off until the script is here: the browser would otherwise put the
                  details in the page address and reload. */}
              <button type="submit" disabled={!ready || busy} className="btn w-full bg-pine-900 !px-3 text-pure hover:bg-pine disabled:cursor-wait">
                {busy ? 'Making your link…' : 'Generate my link'}
              </button>
              {errors.link ? <p className="mt-2 text-[13px] font-semibold">{errors.link}</p> : null}
              <p className="mt-3 text-[13px] leading-snug">Free demo link, open for 30 seconds. For a permanent link, choose a plan.</p>
            </>
          )}
        </div>
      </div>
    </form>
  )
}
