import { useEffect, useState } from 'react'
import useSeo, { faqSchema, productSchema } from '../lib/useSeo.js'
import Reveal from '../components/Reveal.jsx'
import Faq from '../components/Faq.jsx'
import CtaBand from '../components/CtaBand.jsx'
import { BillingToggle, PlanGrid, money, perOf, priceOf } from '../components/PlanCards.jsx'
import { Check, Minus, Shield, Star, Users } from '../components/Icons.jsx'
import { forgetDraft, priceText, takeDraft } from '../lib/draft.js'
import { comparison, plans, pricingFaqs } from '../data/site.js'

// Module scope keeps the object identity stable across renders.
const jsonLd = [productSchema(plans), faqSchema(pricingFaqs)]

function Cell({ value, highlight }) {
  const base = `px-4 py-4 align-top text-[13px] ${
    highlight ? 'bg-violet-500/[0.06]' : ''
  }`

  if (value === true) {
    return (
      <td className={`${base} text-center`}>
        <Check className="mx-auto text-success" aria-label="Included" role="img" />
      </td>
    )
  }
  if (value === false) {
    return (
      <td className={`${base} text-center`}>
        <Minus className="mx-auto text-zinc-600" aria-label="Not included" role="img" />
      </td>
    )
  }
  return <td className={`${base} text-zinc-300`}>{value}</td>
}

const guarantees = [
  {
    icon: Shield,
    title: '14-day money-back guarantee',
    body: 'Try it on a live site. If it does not fit, one email gets your money back — no interrogation.',
  },
  {
    icon: Star,
    title: 'No transaction fees',
    body: 'MethodePay never touches your money. Buyers pay you directly and we take no cut of anything.',
  },
  {
    icon: Users,
    title: 'No automatic renewal',
    body: 'Monthly or yearly, there is no contract. We email you before your plan ends and you decide whether to renew.',
  },
]

export default function Pricing() {
  const [billing, setBilling] = useState('yearly')
  // The link set up on the home page, when the visitor came to keep it.
  const [draft, setDraft] = useState(null)

  useEffect(() => {
    const found = takeDraft()
    if (!found) return
    setDraft(found)
    setBilling('monthly')
  }, [])

  useSeo({
    title: 'Pricing',
    description:
      'MethodePay pricing: Starter $4.90/month, Professional $11/month and Agency $24/month, or about a third less billed yearly. Build and preview for free, with no transaction fees.',
    path: '/pricing',
    jsonLd,
  })

  return (
    <>
      <section className="relative overflow-hidden">

        <div className="container-page relative py-16 sm:py-20">
          <Reveal className="max-w-2xl">
            <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tightest text-white sm:text-5xl">
              Simple plans. Keep all of your revenue.
            </h1>
            <p className="lead mt-5">
              Three plans, no per-order fees, no revenue share, and hosting included. Pick by
              how many products you sell and which payment methods you need.
            </p>
          </Reveal>

          {draft ? (
            <div className="mt-9 flex max-w-2xl flex-wrap items-center gap-x-5 gap-y-4 rounded-2xl bg-note p-5 text-pine-900">
              {draft.image ? <img src={draft.image} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" /> : null}
              <div className="min-w-[14rem] flex-1">
                <h2 className="text-lg font-extrabold leading-snug">Keep your payment link active</h2>
                <p className="mt-1 break-words text-[15px]">
                  {draft.title}, {priceText(draft.amount, draft.currency)}. Choose a plan, create your store and pay. Your link takes payments as soon as your plan is paid.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    forgetDraft()
                    setDraft(null)
                  }}
                  className="mt-2 rounded text-sm font-semibold underline underline-offset-4"
                >
                  Continue without this link
                </button>
              </div>
            </div>
          ) : null}

          <Reveal delay={90} className="mt-9 flex">
            <BillingToggle billing={billing} setBilling={setBilling} />
          </Reveal>

          <div className="mt-12">
            <PlanGrid billing={billing} draft={draft} />
          </div>
        </div>
      </section>

      {/* Guarantees */}
      <section className="border-y border-white/[0.06] bg-white/[0.015]">
        <div className="container-page py-14">
          <ul className="grid gap-5 md:grid-cols-3">
            {guarantees.map((g, i) => (
              <Reveal key={g.title} delay={i * 80} as="li">
                <div className="flex h-full gap-3.5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-success/25 bg-success/10 text-success">
                    <g.icon />
                  </span>
                  <span>
                    <span className="block text-sm font-bold tracking-tight text-white">
                      {g.title}
                    </span>
                    <span className="mt-1 block text-[13px] leading-relaxed text-zinc-400">
                      {g.body}
                    </span>
                  </span>
                </div>
              </Reveal>
            ))}
          </ul>
        </div>
      </section>

      {/* Comparison */}
      <section id="compare" className="scroll-mt-20">
        <div className="container-page py-20 sm:py-24">
          <Reveal className="max-w-2xl">
            <h2 className="text-3xl font-extrabold tracking-tightest text-white sm:text-4xl">
              What each plan includes
            </h2>
            <p className="lead mt-4">
              The three plans, feature by feature.
            </p>
          </Reveal>

          <Reveal delay={100} className="mt-12">
            <div className="glass overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left">
                <caption className="sr-only">
                  Feature comparison of the Starter, Professional and Agency plans
                </caption>
                <thead>
                  <tr className="border-b border-white/[0.08]">
                    <th
                      scope="col"
                      className="px-4 py-5 text-[11px] font-semibold uppercase tracking-widest text-zinc-500"
                    >
                      Feature
                    </th>
                    {plans.map((p) => (
                      <th
                        key={p.id}
                        scope="col"
                        className={`px-4 py-5 ${p.popular ? 'bg-violet-500/[0.08]' : ''}`}
                      >
                        <span className="block text-sm font-bold tracking-tight text-white">
                          {p.name}
                        </span>
                        <span className="mt-0.5 block text-xs text-zinc-400">
                          {money(priceOf(p, billing))}
                          {perOf(billing)}
                        </span>
                        {p.popular && (
                          <span className="mt-1.5 inline-block rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-300">
                            Most popular
                          </span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((r) => (
                    <tr key={r.row} className="border-b border-white/[0.05] last:border-0">
                      <th
                        scope="row"
                        className="px-4 py-4 align-top text-[13px] font-semibold text-white"
                      >
                        {r.row}
                      </th>
                      <Cell value={r.starter} />
                      <Cell value={r.professional} highlight />
                      <Cell value={r.agency} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Reveal>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 border-t border-white/[0.06] bg-white/[0.015]">
        <div className="container-page py-20 sm:py-24">
          <Reveal className="max-w-2xl">
            <h2 className="text-3xl font-extrabold tracking-tightest text-white sm:text-4xl">
              Before you buy
            </h2>
          </Reveal>
          <div className="mt-12">
            <Faq items={pricingFaqs} />
          </div>
        </div>
      </section>

      <CtaBand
        title="Pick a plan and take a payment today."
        sub="Every plan is hosted, and needs no WooCommerce or WordPress. Build and preview for free first."
      />
    </>
  )
}
