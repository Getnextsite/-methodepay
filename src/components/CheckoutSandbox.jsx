import { useEffect, useMemo, useState } from 'react'
import { checkoutDesigns } from '../data/site.js'
import BrandIcon from './BrandIcon.jsx'
import { Check } from './Icons.jsx'

const CURRENCIES = { USD: '$', EUR: '€', GBP: '£', MAD: 'MAD ', NGN: '₦', AED: 'AED ' }
// Rough display rates for the sandbox only; the live checkout quotes at payment time.
const TO_USD = { USD: 1, EUR: 1.08, GBP: 1.27, MAD: 0.1, NGN: 0.00065, AED: 0.272 }

const METHODS = [
  { id: 'crypto', rail: 'crypto', name: 'USDC', sub: 'Crypto · sent to your wallet' },
  { id: 'card', rail: 'stripe', name: 'Card', sub: 'Visa, Mastercard · Stripe' },
  { id: 'paypal', rail: 'paypal', name: 'PayPal', sub: 'Wallet or card' },
  { id: 'whatsapp', rail: 'whatsapp', name: 'WhatsApp', sub: 'Chat to pay' },
  { id: 'bank', rail: 'bank_transfer', name: 'Bank transfer', sub: 'IBAN / RIB' },
  { id: 'western_union', rail: 'western_union', name: 'Western Union', sub: 'Cash pickup' },
]

const ACCENTS = ['#12d6a0', '#3b82f6', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899']

function sandboxAddress() {
  const bytes = new Uint8Array(20)
  crypto.getRandomValues(bytes)
  return `0x${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

function formatPrice(amount, currency) {
  const n = Number(amount) || 0
  return `${CURRENCIES[currency]}${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
}

/* ------------------------------------------------------------ the preview */

function Field({ label, wide = false }) {
  return (
    <div className={wide ? 'col-span-2' : ''}>
      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-[#8a94a0]">{label}</p>
      <div className="mt-1 h-7 rounded-md border border-[#ffffff14] bg-[#ffffff08]" />
    </div>
  )
}

function Buyer() {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label="Full name" />
      <Field label="Email" />
      <Field label="Country" wide />
    </div>
  )
}

function Methods({ methods, selected, onSelect, accent, tiles = false }) {
  if (!methods.length) {
    return <p className="rounded-lg border border-dashed border-[#ffffff26] p-3 text-[11px] text-[#8a94a0]">Switch on a payment method to show it here.</p>
  }
  return (
    <ul className={tiles ? 'grid grid-cols-2 gap-2' : 'space-y-1.5'}>
      {methods.map((m) => {
        const on = m.id === selected
        return (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => onSelect(m.id)}
              aria-pressed={on}
              className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 text-left transition-colors ${tiles ? 'py-2.5' : 'py-2'}`}
              style={{ borderColor: on ? accent : '#ffffff14', background: on ? `${accent}1a` : '#ffffff05' }}
            >
              <BrandIcon rail={m.rail} size={tiles ? 24 : 20} />
              <span className="min-w-0">
                <span className="block text-[12px] font-semibold text-[#f1f5f4]">{m.name}</span>
                <span className="block truncate text-[10px] text-[#8a94a0]">{m.sub}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function PayStep({ method, product, accent, address, onBack }) {
  const ref = 'MP-SBX42'
  const usdc = (Number(product.price) || 0) * TO_USD[product.currency]
  return (
    <div className="space-y-3">
      <button type="button" onClick={onBack} className="text-[11px] font-semibold text-[#8a94a0] hover:text-[#f1f5f4]">
        ← Back to payment methods
      </button>
      {method.id === 'crypto' ? (
        <>
          <p className="text-[13px] font-bold text-[#f1f5f4]">Send exactly</p>
          <p className="font-display text-2xl font-bold text-[#f1f5f4]">
            {usdc.toFixed(2)} <span className="text-base">USDC</span>
          </p>
          <p className="inline-flex items-center gap-1.5 rounded-full border border-[#ffffff1f] px-2 py-0.5 text-[10.5px] font-semibold text-[#cdd5d2]">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
            Network: Polygon
          </p>
          <div>
            <p className="text-[9.5px] font-semibold uppercase tracking-wider text-[#8a94a0]">To this address</p>
            <p className="mt-1 break-all rounded-lg border border-[#ffffff14] bg-[#ffffff08] p-2.5 font-mono text-[11px] leading-relaxed text-[#f1f5f4]">
              {address || 'Generating address…'}
            </p>
          </div>
          <p className="rounded-lg border border-[#f59e0b55] bg-[#f59e0b14] p-2.5 text-[10.5px] leading-relaxed text-[#fcd38a]">
            Sandbox address, generated for this preview only. Nobody monitors it — do not send
            funds. On your live checkout this is your own wallet address.
          </p>
        </>
      ) : method.id === 'card' || method.id === 'paypal' ? (
        <p className="text-[12px] leading-relaxed text-[#cdd5d2]">
          The buyer is sent to {method.id === 'card' ? 'Stripe’s' : 'PayPal’s'} secure page to pay{' '}
          {formatPrice(product.price, product.currency)}. Card details are never typed on your
          checkout, and the order marks itself paid when they finish.
        </p>
      ) : method.id === 'whatsapp' ? (
        <p className="text-[12px] leading-relaxed text-[#cdd5d2]">
          WhatsApp opens with the message already written: “I want to pay{' '}
          {formatPrice(product.price, product.currency)} for {product.name || 'my order'}. Order {ref}.”
        </p>
      ) : (
        <div className="space-y-1.5 text-[12px] text-[#cdd5d2]">
          <p>
            Pay {formatPrice(product.price, product.currency)} using the details you publish, and
            quote this reference:
          </p>
          <p className="font-mono text-base font-bold text-[#f1f5f4]">{ref}</p>
          <p className="text-[11px] text-[#8a94a0]">The buyer then confirms, and you mark the order paid.</p>
        </div>
      )}
    </div>
  )
}

function CheckoutPreview({ design, product, methods, accent, address }) {
  const [selected, setSelected] = useState(methods[0]?.id ?? null)
  const [paying, setPaying] = useState(false)

  useEffect(() => {
    if (!methods.some((m) => m.id === selected)) setSelected(methods[0]?.id ?? null)
  }, [methods, selected])
  useEffect(() => setPaying(false), [design])

  const method = methods.find((m) => m.id === selected)
  const price = formatPrice(product.price, product.currency)
  const name = product.name || 'Your product'
  const initial = name.trim().charAt(0).toUpperCase() || 'P'

  const payButton = (
    <button
      type="button"
      disabled={!method}
      onClick={() => setPaying(true)}
      className="w-full rounded-lg py-2.5 text-[13px] font-bold text-[#04140e] transition-opacity disabled:opacity-40"
      style={{ background: accent }}
    >
      Pay {price}
    </button>
  )
  const checkoutBody = paying && method ? (
    <PayStep method={method} product={product} accent={accent} address={address} onBack={() => setPaying(false)} />
  ) : (
    <div className="space-y-3">
      {design !== 'Express' && <Buyer />}
      <div>
        <p className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-[#8a94a0]">How would you like to pay?</p>
        <Methods methods={methods} selected={selected} onSelect={setSelected} accent={accent} tiles={design === 'Express'} />
      </div>
      {design === 'Express' && <Buyer />}
      {payButton}
    </div>
  )

  const summary = (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: accent }}>
        {product.type === 'physical' ? 'Ships to you' : 'Instant access'}
      </p>
      <p className="mt-1 text-[15px] font-bold text-[#f1f5f4]">{name}</p>
      <p className="mt-1 text-[11.5px] leading-relaxed text-[#9aa6a1]">{product.description || 'Your description shows here.'}</p>
      <p className="mt-3 font-display text-2xl font-bold text-[#f1f5f4]">{price}</p>
    </div>
  )

  const trust = (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[#9aa6a1]">
      {['Secure checkout', '30-day guarantee', 'Human support'].map((t) => (
        <li key={t} className="flex items-center gap-1">
          <Check width={11} height={11} style={{ color: accent }} />
          {t}
        </li>
      ))}
    </ul>
  )

  const store = <p className="text-[11px] font-bold text-[#f1f5f4]">Atlas Digital</p>

  let layout
  if (design === 'Classic' || design === 'Trust') {
    layout = (
      <div className="grid gap-4 sm:grid-cols-[0.9fr_1.1fr]">
        <div className="space-y-4">
          {store}
          {summary}
          {design === 'Trust' && (
            <>
              {trust}
              <blockquote className="rounded-lg border border-[#ffffff14] bg-[#ffffff05] p-2.5 text-[11px] italic leading-relaxed text-[#cdd5d2]">
                “Paid with USDC, had access in seconds.”
                <span className="mt-1 block not-italic text-[10px] text-[#8a94a0]">— Verified buyer</span>
              </blockquote>
            </>
          )}
        </div>
        <div className="rounded-xl border border-[#ffffff10] bg-[#ffffff04] p-3">{checkoutBody}</div>
      </div>
    )
  } else if (design === 'Lite') {
    layout = (
      <div className="mx-auto max-w-[300px] space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate text-[14px] font-bold text-[#f1f5f4]">{name}</p>
          <p className="shrink-0 font-display text-lg font-bold text-[#f1f5f4]">{price}</p>
        </div>
        {checkoutBody}
      </div>
    )
  } else if (design === 'Storefront') {
    layout = (
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <div
            className="grid aspect-square place-items-center rounded-xl text-5xl font-bold text-[#04140e]"
            style={{ background: `linear-gradient(135deg, ${accent}, ${accent}66)` }}
            aria-hidden="true"
          >
            {initial}
          </div>
          <div className="mt-3">{summary}</div>
        </div>
        <div>{checkoutBody}</div>
      </div>
    )
  } else if (design === 'Hero') {
    layout = (
      <div className="space-y-4 text-center">
        <div>
          {store}
          <p className="mt-2 font-display text-2xl font-bold leading-tight text-[#f1f5f4]">Get {name}</p>
          <p className="mx-auto mt-1 max-w-sm text-[11.5px] text-[#9aa6a1]">{product.description || 'Your description shows here.'}</p>
          <p className="mt-2 font-display text-3xl font-bold" style={{ color: accent }}>{price}</p>
        </div>
        <div className="mx-auto max-w-[340px] rounded-xl border border-[#ffffff10] bg-[#ffffff04] p-3 text-left">{checkoutBody}</div>
      </div>
    )
  } else {
    layout = (
      <div className="mx-auto max-w-[360px] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            {store}
            <p className="truncate text-[14px] font-bold text-[#f1f5f4]">{name}</p>
          </div>
          <p className="shrink-0 font-display text-xl font-bold text-[#f1f5f4]">{price}</p>
        </div>
        {checkoutBody}
      </div>
    )
  }

  return <div className="p-4 sm:p-5">{layout}</div>
}

/* --------------------------------------------------------------- the form */

export default function CheckoutSandbox() {
  const [product, setProduct] = useState({
    name: 'Pro membership',
    price: '29',
    currency: 'USD',
    description: 'A year of access to every course, template and live session.',
    type: 'digital',
  })
  const [enabled, setEnabled] = useState(['crypto', 'card', 'whatsapp', 'bank'])
  const [accent, setAccent] = useState(ACCENTS[0])
  const [design, setDesign] = useState(checkoutDesigns[0].name)
  const [address, setAddress] = useState('')

  // Generated in the browser after hydration, so the prerendered HTML stays stable.
  useEffect(() => setAddress(sandboxAddress()), [])

  const methods = useMemo(() => METHODS.filter((m) => enabled.includes(m.id)), [enabled])
  const set = (key) => (e) => setProduct((p) => ({ ...p, [key]: e.target.value }))
  const toggle = (id) => setEnabled((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))

  const input =
    'w-full rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-2 text-sm text-white outline-none transition-colors placeholder:text-zinc-500 focus:border-violet-500/60'

  return (
    <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      {/* product setup */}
      <form className="glass space-y-4 p-5" onSubmit={(e) => e.preventDefault()} aria-label="Sandbox product">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-bold tracking-tight text-white">Your product</h3>
          <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
            Sandbox
          </span>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-zinc-400">Name</span>
          <input className={input} value={product.name} onChange={set('name')} maxLength={60} />
        </label>

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-400">Price</span>
            <input className={input} value={product.price} onChange={set('price')} inputMode="decimal" maxLength={10} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-400">Currency</span>
            <select className={input} value={product.currency} onChange={set('currency')}>
              {Object.keys(CURRENCIES).map((c) => (
                <option key={c} value={c} className="bg-[#0b0f14]">
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-zinc-400">Description</span>
          <textarea className={`${input} resize-none`} rows={2} value={product.description} onChange={set('description')} maxLength={160} />
        </label>

        <fieldset>
          <legend className="mb-1 block text-xs font-medium text-zinc-400">Kind</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {['digital', 'physical'].map((t) => (
              <label
                key={t}
                className={`cursor-pointer rounded-lg border px-3 py-1.5 text-center text-[13px] font-semibold capitalize transition-colors ${
                  product.type === t ? 'border-violet-500/50 bg-violet-500/[0.1] text-white' : 'border-white/[0.08] text-zinc-400 hover:text-white'
                }`}
              >
                <input type="radio" name="sandbox-kind" value={t} checked={product.type === t} onChange={set('type')} className="sr-only" />
                {t}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 block text-xs font-medium text-zinc-400">Brand colour</legend>
          <div className="flex gap-2">
            {ACCENTS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setAccent(c)}
                aria-label={`Brand colour ${c}`}
                aria-pressed={accent === c}
                className={`h-7 w-7 rounded-full ring-offset-2 ring-offset-ink transition ${accent === c ? 'ring-2 ring-white/70' : ''}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 block text-xs font-medium text-zinc-400">Payment methods</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {METHODS.map((m) => {
              const on = enabled.includes(m.id)
              return (
                <label
                  key={m.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-[12.5px] transition-colors ${
                    on ? 'border-violet-500/40 bg-violet-500/[0.08] text-white' : 'border-white/[0.08] text-zinc-400 hover:text-white'
                  }`}
                >
                  <input type="checkbox" checked={on} onChange={() => toggle(m.id)} className="sr-only" />
                  <BrandIcon rail={m.rail} size={18} />
                  <span className="truncate">{m.name}</span>
                </label>
              )
            })}
          </div>
        </fieldset>
      </form>

      {/* live preview */}
      <div className="glass min-w-0 overflow-hidden">
        <div role="tablist" aria-label="Preview design" className="flex gap-1 overflow-x-auto border-b border-white/[0.07] p-2 [scrollbar-width:none]">
          {checkoutDesigns.map((d) => (
            <button
              key={d.name}
              type="button"
              role="tab"
              aria-selected={design === d.name}
              onClick={() => setDesign(d.name)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                design === d.name ? 'bg-white/[0.08] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {d.name}
            </button>
          ))}
        </div>
        <div className="p-3 sm:p-4">
          <div className="overflow-hidden rounded-xl border border-white/[0.1] bg-[#0c1116]">
            <div className="flex items-center gap-2 border-b border-[#ffffff12] bg-[#ffffff08] px-3 py-2" aria-hidden="true">
              <span className="flex gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#ff5f57]" />
                <span className="h-2 w-2 rounded-full bg-[#febc2e]" />
                <span className="h-2 w-2 rounded-full bg-[#28c840]" />
              </span>
              <span className="ml-1 min-w-0 truncate font-mono text-[10.5px] text-[#9aa6a1]">
                app.methodepay.com/c/your-store/{(product.name || 'product').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'product'}
              </span>
            </div>
            <CheckoutPreview design={design} product={product} methods={methods} accent={accent} address={address} />
          </div>
          <p className="mt-3 text-center text-xs text-zinc-500">
            A preview of what your buyers see. Nothing here is charged or saved.
          </p>
        </div>
      </div>
    </div>
  )
}
