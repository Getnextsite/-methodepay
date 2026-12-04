import { useState } from 'react'
import { Link } from 'react-router-dom'
import useSeo, { faqSchema, productSchema } from '../lib/useSeo.js'
import Reveal from '../components/Reveal.jsx'
import Glow from '../components/Glow.jsx'
import SectionHeading from '../components/SectionHeading.jsx'
import HeroShowcase, { Frame } from '../components/HeroShowcase.jsx'
import Shot from '../components/Shot.jsx'
import BrandIcon from '../components/BrandIcon.jsx'
import StatsBand from '../components/StatsBand.jsx'
import DesignGallery from '../components/DesignGallery.jsx'
import CheckoutSandbox from '../components/CheckoutSandbox.jsx'
import PaymentWall from '../components/PaymentWall.jsx'
import LiveEditorDemo from '../components/LiveEditorDemo.jsx'
import Faq from '../components/Faq.jsx'
import CtaBand from '../components/CtaBand.jsx'
import { BillingToggle, PlanGrid } from '../components/PlanCards.jsx'
import * as Icons from '../components/Icons.jsx'
import {
  homeFaqs,
  homeFeatures,
  plans,
  steps,
  testimonials,
} from '../data/site.js'

// Module scope keeps the object identity stable across renders.
const jsonLd = [productSchema(plans), faqSchema(homeFaqs)]

const pains = [
  {
    title: 'Rejected by Stripe.',
    body: 'Wrong country, wrong category, wrong risk score. You never got a reason — just a closed account and a balance on hold.',
  },
  {
    title: 'Customers without cards.',
    body: 'Most of your buyers pay with mobile money, a bank app or cash. A card form is a wall, not a checkout.',
  },
  {
    title: 'WooCommerce for one button.',
    body: 'Forty tables, a cron queue and a settings maze — to sell a single product. There is a smaller way to do this.',
  },
]

/** Feeds the cursor position to the .spotlight highlight on a card. */
function trackSpotlight(event) {
  const el = event.currentTarget
  const rect = el.getBoundingClientRect()
  el.style.setProperty('--mx', `${event.clientX - rect.left}px`)
  el.style.setProperty('--my', `${event.clientY - rect.top}px`)
}

export default function Home() {
  const [billing, setBilling] = useState('yearly')

  useSeo({
    title: 'MethodePay — Accept payments anywhere. No WooCommerce. No rejections.',
    description:
      'A hosted checkout with 17 payment methods plus your own, 6 checkout designs, a live design editor and instant delivery. Built for merchants in MENA, Africa, LATAM and Southeast Asia.',
    path: '/',
    jsonLd,
  })

  return (
    <>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0 grid-lines" />
        <Glow className="-top-64 left-[-10%]" size={820} color="rgb(var(--p)/0.30)" />
        <Glow className="-top-40 right-[-8%]" size={720} color="rgb(var(--s)/0.24)" />

        <div className="container-page relative grid grid-cols-1 items-center gap-14 pb-16 pt-12 sm:pt-16 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10 lg:pb-24 lg:pt-20">
          <div className="min-w-0 max-w-2xl">
            <p className="eyebrow">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-pulse-ring rounded-full bg-success motion-reduce:animate-none" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
              </span>
              17 payment methods + your own · nothing to install
            </p>

            <h1 className="mt-6 text-[2.3rem] font-extrabold leading-[1.04] tracking-tightest text-white sm:text-6xl lg:text-[3.35rem] xl:text-[3.75rem]">
              Accept payments anywhere.
              <span className="block gradient-text">No WooCommerce. No rejections.</span>
            </h1>

            <p className="lead mt-6 max-w-xl">
              Rejected by Stripe? Customers without cards? Take the payment anyway. One
              dashboard, six checkout designs, and every rail your buyers already use, with
              delivery on autopilot.
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link to="/pricing" className="btn-primary !px-7 !py-3.5 !text-[15px]">
                Get MethodePay
                <Icons.ArrowRight width={16} height={16} />
              </Link>
              <a href="#demo" className="btn-secondary !px-7 !py-3.5 !text-[15px]">
                See live demo
              </a>
            </div>

            <ul className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-[13px] font-medium text-zinc-400">
              {['No transaction fees, ever', '14-day money-back guarantee', 'Live in an afternoon'].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <Icons.Check width={15} height={15} className="text-success" />
                  {t}
                </li>
              ))}
            </ul>

            <div className="mt-10 flex items-center gap-4 border-t border-white/[0.07] pt-6">
              <div className="flex -space-x-2" aria-hidden="true">
                {['stripe', 'paypal', 'whatsapp', 'crypto', 'western_union', 'op_binance'].map((r) => (
                  <span key={r} className="grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-[rgb(var(--solid))]">
                    <BrandIcon rail={r} size={22} />
                  </span>
                ))}
              </div>
              <p className="text-[13px] leading-snug text-zinc-400">
                Cards, PayPal, WhatsApp, crypto, cash and more,
                <span className="block text-zinc-500">on one hosted checkout.</span>
              </p>
            </div>
          </div>

          <HeroShowcase />
        </div>
      </section>

      {/* ── Payment method wall ──────────────────────────────── */}
      <section className="border-y border-white/[0.06] bg-white/[0.015] py-12">
        <Reveal>
          <p className="mb-7 px-5 text-center text-xs font-bold uppercase tracking-widest text-zinc-500">
            Every way your customers already pay
          </p>
        </Reveal>
        <PaymentWall />
      </section>

      {/* ── Numbers ──────────────────────────────────────────── */}
      <section className="container-page pt-16 sm:pt-20">
        <Reveal>
          <StatsBand />
        </Reveal>
      </section>

      {/* ── Dashboard ────────────────────────────────────────── */}
      <section className="container-page pt-20 sm:pt-28">
        <div className="grid items-center gap-12 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <SectionHeading
              align="left"
              eyebrow="One back office"
              title="Every rail lands in one dashboard."
              sub="Card, crypto, WhatsApp or cash: each order arrives in the same list, with what needs your eyes flagged first."
            />
            <Reveal delay={80}>
              <ul className="mt-8 space-y-4">
                {[
                  ['Revenue against last period', 'Net revenue, paid orders, conversion and average order, compared with the period before.'],
                  ['Orders that need you', 'Manual payments wait for your confirmation; nothing is delivered until you say so.'],
                  ['Where the money comes from', 'Revenue by payment method and by product, so you know which rails earn their place.'],
                ].map(([t, b]) => (
                  <li key={t} className="flex gap-3">
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-violet-500/15 text-violet-400">
                      <Icons.Check width={14} height={14} />
                    </span>
                    <span>
                      <span className="block text-[15px] font-semibold text-white">{t}</span>
                      <span className="mt-0.5 block text-sm leading-relaxed text-zinc-400">{b}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
          <Reveal delay={120}>
            <Frame url="app.methodepay.com/dashboard">
              <Shot
                name="dashboard-overview"
                alt="The MethodePay dashboard: net revenue, paid orders, conversion, a revenue chart and revenue by payment method."
                sizes="(min-width: 1024px) 680px, 94vw"
              />
            </Frame>
          </Reveal>
        </div>
      </section>

      {/* ── Pain ─────────────────────────────────────────────── */}
      <section className="container-page py-20 sm:py-28">
        <SectionHeading
          eyebrow="The problem"
          title="Your product is fine. Your payment page is the bottleneck."
          sub="Three things kill more sales in emerging markets than price ever does."
        />
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {pains.map((p, i) => (
            <Reveal key={p.title} delay={i * 90}>
              <div className="glass glass-hover h-full p-6">
                <p className="font-mono text-xs text-violet-400">0{i + 1}</p>
                <h3 className="mt-3 text-lg font-bold tracking-tight text-white">{p.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">{p.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── Feature grid ─────────────────────────────────────── */}
      <section className="relative overflow-hidden">
        <Glow className="left-1/2 top-0 -translate-x-1/2" size={700} color="rgb(var(--p)/0.16)" />
        <div className="container-page relative py-20 sm:py-24">
          <SectionHeading
            eyebrow="What you get"
            title="Everything a checkout needs. Nothing a store doesn’t."
            sub="One hosted checkout, not a stack of plugins you have to keep alive."
          />

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {homeFeatures.map((f, i) => {
              const Icon = Icons[f.icon]
              return (
                <Reveal key={f.title} delay={(i % 3) * 80}>
                  <article className="glass glass-hover spotlight h-full p-6" onMouseMove={trackSpotlight}>
                    <span className="grid h-11 w-11 place-items-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-400">
                      <Icon />
                    </span>
                    <h3 className="mt-4 text-base font-bold tracking-tight text-white">
                      {f.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">{f.body}</p>
                  </article>
                </Reveal>
              )
            })}
          </div>

          <Reveal delay={120} className="mt-8 text-center">
            <Link
              to="/features"
              className="inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-violet-400 transition hover:text-violet-300"
            >
              See every feature in detail
              <Icons.ArrowRight width={16} height={16} />
            </Link>
          </Reveal>
        </div>
      </section>

      {/* ── Checkout designs ─────────────────────────────────── */}
      <section className="container-page pb-20 sm:pb-28">
        <SectionHeading
          eyebrow="Checkout designs"
          title="Six checkouts. Pick the one that sells."
          sub="Six layouts, one set of payment methods. Switch design in one click and keep every setting."
        />
        <Reveal delay={100} className="mt-10">
          <DesignGallery />
        </Reveal>
      </section>

      {/* ── Sandbox ──────────────────────────────────────────── */}
      <section id="sandbox" className="scroll-mt-24 border-t border-white/[0.06]">
        <div className="container-page py-20 sm:py-24">
          <SectionHeading
            eyebrow="Sandbox"
            title="Set up a product. See it in every design."
            sub="Name it, price it, pick your payment methods and colour, then flip through all six checkouts. Choose USDC and press Pay to see the address MethodePay generates for the order."
          />
          <Reveal delay={100} className="mt-10">
            <CheckoutSandbox />
          </Reveal>
        </div>
      </section>

      {/* ── How it works ─────────────────────────────────────── */}
      <section className="border-y border-white/[0.06] bg-white/[0.015]">
        <div className="container-page py-20 sm:py-24">
          <SectionHeading
            eyebrow="How it works"
            title="Live in an afternoon, not a sprint."
            sub="Three steps between signing up and the first payment landing."
          />

          <ol className="mt-12 grid gap-5 md:grid-cols-3">
            {steps.map((s, i) => (
              <Reveal key={s.n} delay={i * 100} as="li">
                <div className="glass glass-hover relative h-full p-6">
                  <span
                    className="absolute right-5 top-4 font-mono text-4xl font-bold text-white/[0.06]"
                    aria-hidden="true"
                  >
                    {s.n}
                  </span>
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-500 text-sm font-bold text-onaccent">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 text-base font-bold tracking-tight text-white">
                    {s.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">{s.body}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Live editor demo ─────────────────────────────────── */}
      <section id="demo" className="scroll-mt-24">
        <div className="container-page py-20 sm:py-28">
          <SectionHeading
            eyebrow="Live checkout editor"
            title="Change it here. Watch it change there."
            sub="This is the real editor model: controls on the left, your checkout on the right, updating as you move. Try it — every control below is live."
          />

          <Reveal delay={100} className="mt-12">
            <LiveEditorDemo />
          </Reveal>

        </div>
      </section>

      {/* ── Testimonials ─────────────────────────────────────── */}
      <section className="defer-render border-y border-white/[0.06] bg-white/[0.015]">
        <div className="container-page py-20 sm:py-24">
          <SectionHeading
            eyebrow="Merchants"
            title="Built with the people the processors ignored."
          />
          <div className="mt-12 grid gap-5 sm:grid-cols-2">
            {testimonials.map((t, i) => (
              <Reveal key={t.name} delay={(i % 2) * 90}>
                <figure className="glass glass-hover flex h-full flex-col p-6">
                  <blockquote className="text-[15px] leading-relaxed text-zinc-200">
                    “{t.quote}”
                  </blockquote>
                  <figcaption className="mt-5 flex items-center gap-3">
                    <span
                      className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-violet-500/30 to-indigo-500/30 text-xs font-bold text-violet-200"
                      aria-hidden="true"
                    >
                      {t.initials}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-white">{t.name}</span>
                      <span className="block text-xs text-zinc-500">{t.role}</span>
                    </span>
                  </figcaption>
                </figure>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ── Pricing preview ──────────────────────────────────── */}
      <section className="defer-render relative overflow-hidden">
        <Glow className="left-1/2 top-10 -translate-x-1/2" size={640} color="rgb(var(--p)/0.16)" />
        <div className="container-page relative py-20 sm:py-24">
          <SectionHeading
            eyebrow="Pricing"
            title="One payment. No cut of your sales."
            sub="MethodePay never touches your money — buyers pay you directly, and there is no transaction fee on top."
          />

          <Reveal delay={80} className="mt-8 flex justify-center">
            <BillingToggle billing={billing} setBilling={setBilling} />
          </Reveal>

          <div className="mt-12">
            <PlanGrid billing={billing} compact />
          </div>

          <Reveal delay={120} className="mt-8 text-center">
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-violet-400 transition hover:text-violet-300"
            >
              Compare all three plans
              <Icons.ArrowRight width={16} height={16} />
            </Link>
          </Reveal>
        </div>
      </section>

      {/* ── FAQ ──────────────────────────────────────────────── */}
      <section className="defer-render border-t border-white/[0.06] bg-white/[0.015]">
        <div className="container-page py-20 sm:py-24">
          <SectionHeading eyebrow="FAQ" title="Straight answers." />
          <div className="mt-12">
            <Faq items={homeFaqs} />
          </div>
        </div>
      </section>

      <CtaBand />
    </>
  )
}
