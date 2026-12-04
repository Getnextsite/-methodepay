import { useState } from 'react'
import { Link } from 'react-router-dom'
import { checkoutDesigns } from '../data/site.js'
import { GROUPS, paymentGuides } from '../data/payments.js'
import BrandIcon from './BrandIcon.jsx'
import Shot from './Shot.jsx'

const SHORT_GROUP = {
  card: 'Card processors',
  onramp: 'Cards, no merchant account',
  crypto: 'Crypto',
  chat: 'Chat',
  manual: 'Bank, cash & gift cards',
}

// Short labels so three fit per row; the guide page carries the full name.
const SHORT_NAME = {
  'card-to-bitcoin': 'Card to Bitcoin',
  onrampay: 'Card on-ramp',
  'paypal-friends-family': 'PayPal manual',
  'amazon-gift-card': 'Amazon gift card',
  'bitcoin-via-cash-app': 'Cash App BTC',
  'bitcoin-via-paypal': 'PayPal BTC',
  'custom-methods': 'Custom method',
}

const methodGroups = GROUPS.map((g) => ({
  ...g,
  label: SHORT_GROUP[g.id] ?? g.name,
  methods: paymentGuides.filter((p) => p.group === g.id),
})).filter((g) => g.methods.length)

/**
 * The six checkout designs side by side with every payment method they carry.
 * One row of tabs picks the design; the preview is a real capture, cropped to
 * a fixed height so the section stays compact. The method list is the same
 * data as /payments, so it can never drift from what the product offers.
 */
export default function DesignGallery() {
  const [active, setActive] = useState(0)
  const design = checkoutDesigns[active]

  const onKey = (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = (active + step + checkoutDesigns.length) % checkoutDesigns.length
    setActive(next)
    document.getElementById(`design-tab-${next}`)?.focus()
  }

  return (
    <div className="glass overflow-hidden !rounded-3xl">
      {/* design picker */}
      <div className="border-b border-white/[0.07] p-3 sm:p-4">
        <div
          role="tablist"
          aria-label="Checkout designs"
          onKeyDown={onKey}
          className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] sm:grid sm:grid-cols-6"
        >
          {checkoutDesigns.map((d, i) => {
            const on = i === active
            return (
              <button
                key={d.name}
                id={`design-tab-${i}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls="design-panel"
                tabIndex={on ? 0 : -1}
                onClick={() => setActive(i)}
                className={`shrink-0 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                  on ? 'bg-violet-500/[0.12] ring-1 ring-violet-500/50' : 'hover:bg-white/[0.04]'
                }`}
              >
                <span className={`block text-sm font-bold ${on ? 'text-white' : 'text-zinc-300'}`}>{d.name}</span>
                <span className={`block whitespace-nowrap text-[11px] ${on ? 'text-violet-300' : 'text-zinc-500'}`}>{d.tag}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div
        id="design-panel"
        role="tabpanel"
        aria-labelledby={`design-tab-${active}`}
        className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
      >
        {/* preview */}
        <div className="border-b border-white/[0.07] p-4 sm:p-5 lg:border-b-0 lg:border-r">
          <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0b0f14]">
            <div className="flex items-center gap-2 border-b border-pure/10 bg-pure/[0.04] px-3.5 py-2" aria-hidden="true">
              <span className="flex gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#ff5f57]" />
                <span className="h-2 w-2 rounded-full bg-[#febc2e]" />
                <span className="h-2 w-2 rounded-full bg-[#28c840]" />
              </span>
              <span className="ml-1 min-w-0 truncate font-mono text-[10.5px] text-[#9aa6a1]">
                pay.methodepay.com/c/atlas-digital · {design.name.toLowerCase()}
              </span>
            </div>
            <div className="aspect-[16/11] overflow-hidden">
              <Shot
                key={design.name}
                name={`checkout-${design.name.toLowerCase()}`}
                alt={`The ${design.name} checkout design: ${design.blurb}`}
                sizes="(min-width: 1152px) 600px, 94vw"
                className="animate-fade-up !h-full object-cover object-top"
              />
            </div>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-zinc-400">
            <span className="font-semibold text-white">{design.name}.</span> {design.blurb}
          </p>
        </div>

        {/* payment methods */}
        <div className="p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-[15px] font-bold tracking-tight text-white">
              {paymentGuides.length - 1} payment methods + your own
            </h3>
            <Link to="/payments" className="shrink-0 text-xs font-semibold text-violet-400 hover:text-violet-300">
              All details
            </Link>
          </div>
          <p className="mt-1 text-xs text-zinc-500">Every design carries them all; your plan decides which you can switch on. Each links to its setup guide.</p>

          <div className="mt-4 space-y-3.5">
            {methodGroups.map((g) => (
              <div key={g.id}>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{g.label}</p>
                <ul className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-1.5 xl:grid-cols-[repeat(3,minmax(0,1fr))]">
                  {g.methods.map((m) => (
                    <li key={m.slug}>
                      <Link
                        to={`/payments/${m.slug}`}
                        className="flex items-center gap-2 rounded-lg border border-white/[0.06] px-2 py-1.5 transition-colors hover:border-white/20 hover:bg-white/[0.03]"
                      >
                        <BrandIcon rail={m.key} size={22} />
                        <span className="min-w-0 truncate text-[12.5px] font-medium text-zinc-200" title={m.name}>
                          {SHORT_NAME[m.slug] ?? m.name}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
