import { plans } from '../data/site.js'
import { missingOnStarter, planFor, planUrl } from '../lib/draft.js'
import { Check } from './Icons.jsx'

export const money = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`
export const priceOf = (plan, billing) => (billing === 'monthly' ? plan.monthly : plan.yearly)
export const perOf = (billing) => (billing === 'monthly' ? '/month' : '/year')

export function BillingToggle({ billing, setBilling }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <fieldset className="inline-flex rounded-xl border border-white/[0.08] bg-white/[0.03] p-1">
        <legend className="sr-only">Billing period</legend>
        {[
          { id: 'monthly', label: 'Monthly' },
          { id: 'yearly', label: 'Yearly, save a third' },
        ].map((o) => {
          const checked = billing === o.id
          return (
            <label
              key={o.id}
              className={`cursor-pointer rounded-lg px-5 py-2 text-sm font-semibold tracking-tight transition ${
                checked ? 'bg-white text-ink' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <input
                type="radio"
                name="billing"
                value={o.id}
                checked={checked}
                onChange={() => setBilling(o.id)}
                className="sr-only"
              />
              {o.label}
            </label>
          )
        })}
      </fieldset>
      <p className="text-xs text-zinc-500" aria-live="polite">
        {billing === 'yearly'
          ? 'One payment for the year. Nothing renews by itself.'
          : 'One payment for the month. Nothing renews by itself.'}
      </p>
    </div>
  )
}

export function PlanCard({ plan, billing, compact = false, draft = null }) {
  const fits = draft ? planFor(draft) === plan.id : plan.popular
  const missing = draft && plan.id === 'starter' ? missingOnStarter(draft) : []
  const price = priceOf(plan, billing)
  const items = compact ? plan.highlights.slice(0, 5) : plan.highlights

  return (
    <div className="relative flex">
      <div
        className={`glass relative flex w-full flex-col p-6 sm:p-7 ${
          fits
            ? '!border-2 !border-note'
            : ''
        }`}
      >
        {fits && (
          <span className="absolute -top-3 left-6 rounded-md bg-note px-2.5 py-1 text-[13px] font-bold text-pine-900">
            {draft ? 'Fits your link' : 'Most popular'}
          </span>
        )}

        <h3 className="text-lg font-bold tracking-tight text-white">{plan.name}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{plan.tagline}</p>

        <p className="mt-6 flex items-baseline gap-1.5">
          <span className="wide text-4xl font-extrabold tracking-tightest text-white">{money(price)}</span>
          <span className="text-sm text-zinc-500">{perOf(billing)}</span>
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          {billing === 'yearly'
            ? `or ${money(plan.monthly)} billed monthly`
            : `or ${money(plan.yearly)}/year, billed yearly`}
        </p>

        <a
          href={planUrl(plan.id, billing, draft)}
          className={`mt-6 w-full ${fits ? 'btn-primary' : 'btn-secondary'}`}
        >
          {draft ? `Keep my link with ${plan.name}` : plan.cta}
        </a>
        {missing.length ? <p className="mt-3 text-[13px] leading-snug text-zinc-400">Your link would go live without {missing.join(' and ')}.</p> : null}

        <ul className="mt-6 space-y-2.5 text-sm">
          {items.map((h) => (
            <li key={h} className="flex gap-2.5 text-zinc-300">
              <Check
                width={17}
                height={17}
                className="mt-0.5 shrink-0 text-success"
              />
              <span className="leading-snug">{h}</span>
            </li>
          ))}
        </ul>

        {compact && plan.highlights.length > items.length && (
          <p className="mt-3 text-xs text-zinc-500">
            +{plan.highlights.length - items.length} more
          </p>
        )}

        <p className="mt-auto pt-6 text-[11px] text-zinc-500">
          No fee per sale. 14-day money-back guarantee.
        </p>
      </div>
    </div>
  )
}

export function PlanGrid({ billing, compact = false, draft = null }) {
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {plans.map((p) => (
        <PlanCard key={p.id} plan={p} billing={billing} compact={compact} draft={draft} />
      ))}
    </div>
  )
}
