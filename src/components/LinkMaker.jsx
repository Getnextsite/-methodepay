import { useEffect, useId, useRef, useState } from 'react'
import BrandIcon from './BrandIcon.jsx'
import { paymentMethods } from '../data/site.js'
import { signUpUrl } from '../lib/appUrl.js'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'NGN', 'KES', 'ZAR', 'BRL', 'MAD', 'AED']

const METHODS = paymentMethods.filter((m) => m.rail !== 'manual')

function problemsWith(v) {
  const out = {}
  if (!v.title.trim()) out.title = 'Say what the payment is for.'
  if (!/^\d+([.,]\d{1,2})?$/.test(v.amount.trim()) || Number(v.amount.replace(',', '.')) <= 0)
    out.amount = 'Enter an amount, such as 49.00.'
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
 * a mockup of what the buyer will see. No payment details are asked for here:
 * the link is a preview until the store has a plan. The details travel to the sign-up page after "#",
 * which browsers never send to a server; the link becomes real when the store
 * is created there.
 */
export default function LinkMaker() {
  const [v, setV] = useState({ title: '', amount: '', currency: 'USD', method: 'whatsapp' })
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
    // The method picked here is only for the mockup: the link shows them all.
    const draft = { title: v.title.trim(), amount: v.amount.trim(), currency: v.currency, method: 'any' }
    window.location.assign(`${signUpUrl}?from=link#link=${encodeURIComponent(JSON.stringify(draft))}`)
  }

  const price = priceOf(v.amount || (v.title ? 0 : 49), v.currency)
  const picked = METHODS.find((m) => m.rail === v.method) ?? METHODS[0]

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
          Preview your payment link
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
            <legend className="text-sm font-semibold">
              {METHODS.length} ways to be paid. Tap one to preview it.
            </legend>
            <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1 sm:grid-cols-[repeat(auto-fill,minmax(2.4rem,1fr))]">
              {METHODS.map((m) => (
                <label
                  key={m.rail}
                  title={m.name}
                  className={`relative flex h-11 cursor-pointer items-center justify-center rounded-lg border-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine has-[:focus-visible]:ring-offset-1 ${
                    picked.rail === m.rail ? 'border-pine bg-[#eaf2ee]' : 'border-transparent hover:border-[#b9c8c1]'
                  }`}
                >
                  <input type="radio" name="method" value={m.rail} checked={picked.rail === m.rail} onChange={set('method')} className="sr-only" />
                  <BrandIcon rail={m.rail} size={32} />
                  <span className="sr-only">{m.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </div>

      {/* the stub */}
      <div className="slip-stub relative flex flex-col bg-note p-5 text-pine-900 sm:p-6">
        <p className="text-sm font-semibold">Mockup of what your customer sees</p>
        <div className="mt-4 rounded-xl bg-pure p-4 text-[#0e241e]">
          <p className="line-clamp-3 break-words text-[15px] font-semibold leading-snug">{v.title.trim() || 'Logo design'}</p>
          <p className="wide mt-1 break-words text-[1.7rem] font-extrabold leading-tight tabular-nums">{price}</p>
          <p aria-live="polite" className="mt-4 flex min-h-[3.75rem] items-center gap-2.5 rounded-lg border-2 border-pine bg-[#eaf2ee] px-2.5 py-2 text-sm font-semibold leading-tight">
            <BrandIcon rail={picked.rail} size={30} />
            <span className="min-w-0 break-words">{picked.name}</span>
          </p>
          <p className="mt-2 text-[13px] text-[#4a5f57]">and {METHODS.length - 1} more methods</p>
          <p className="mt-3 break-words rounded-lg border border-dashed border-pine px-2 py-2 text-center text-sm font-semibold text-pine">Pay {price}</p>
        </div>
        <div className="mt-6 sm:mt-auto sm:pt-6">
          {/* Off until the script is here: the browser would otherwise put the
              details in the page address and reload. */}
          <button type="submit" disabled={!ready} className="btn w-full bg-pine-900 !px-3 text-pure hover:bg-pine disabled:cursor-wait">
            Create my preview
          </button>
          <p className="mt-3 text-[13px] leading-snug">
            Free to create and preview. To go live and receive money, choose a plan.
          </p>
        </div>
      </div>
    </form>
  )
}
