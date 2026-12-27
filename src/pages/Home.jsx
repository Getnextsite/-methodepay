import { useState } from 'react'
import { Link } from 'react-router-dom'
import useSeo, { faqSchema, productSchema } from '../lib/useSeo.js'
import BrandIcon from '../components/BrandIcon.jsx'
import CtaBand from '../components/CtaBand.jsx'
import Designs from '../components/Designs.jsx'
import Faq from '../components/Faq.jsx'
import LinkMaker from '../components/LinkMaker.jsx'
import Shot from '../components/Shot.jsx'
import Tour from '../components/Tour.jsx'
import { BillingToggle, PlanGrid } from '../components/PlanCards.jsx'
import { homeFaqs, paymentMethods, plans } from '../data/site.js'
import { sortedPosts } from '../data/posts.js'
import { alsoIncluded, riskRails, tour } from '../data/tour.js'
import { formatDate } from './Blog.jsx'

// Module scope keeps the object identity stable across renders.
const jsonLd = [productSchema(plans), faqSchema(homeFaqs)]
const latest = sortedPosts[0]

const heading = 'text-3xl font-extrabold leading-[1.08] text-white sm:text-4xl'

export default function Home() {
  const [billing, setBilling] = useState('yearly')

  useSeo({
    title: 'MethodePay: get paid when card processors say no',
    description:
      'A hosted checkout for high-risk and declined businesses. Take crypto, WhatsApp, bank transfer, cards and 33 payment methods in all, and preview your own payment link in a minute.',
    path: '/',
    jsonLd,
  })

  return (
    <>
      <section className="bg-pine text-pure">
        <div className="container-page grid gap-12 pb-16 pt-10 sm:pb-24 sm:pt-16 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <h1 className="text-[2.6rem] font-extrabold leading-[1.02] sm:text-6xl">Get paid when card processors say no</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-pure/85">
              MethodePay is a checkout for businesses that Stripe and PayPal turn away. Take crypto, WhatsApp and bank
              transfer without asking anyone for approval, and add cards when you can.
            </p>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-pure/85">
              Payments go straight to you. We never hold your money or take a cut of a sale.
            </p>
            <a href="#sell" className="mt-8 inline-block rounded font-semibold text-pure underline decoration-note decoration-2 underline-offset-8 hover:decoration-pure">
              See what is inside
            </a>
          </div>
          <div id="create-link" className="scroll-mt-20 lg:col-span-7">
            <LinkMaker />
          </div>
        </div>
      </section>

      <section aria-labelledby="risk-title">
        <div className="container-page py-16 sm:py-24">
          <div className="max-w-3xl">
            <h2 id="risk-title" className={heading}>
              Called high-risk? Here is what you can still switch on
            </h2>
            <p className="mt-4 text-[17px] leading-relaxed text-zinc-400">
              Courses, coaching, supplements, travel, subscriptions, trading education and new stores in unsupported
              countries are often declined for the category, not the conduct. Most of these methods never go through a card
              processor.
            </p>
          </div>

          <table className="mt-10 w-full text-left text-[15px]">
            <thead className="max-md:sr-only">
              <tr className="text-sm text-zinc-500">
                <th className="pb-3 font-semibold">Method</th>
                <th className="pb-3 font-semibold">What you need</th>
                <th className="pb-3 font-semibold">Processor approval</th>
                <th className="pb-3 font-semibold">Can a buyer reverse it?</th>
              </tr>
            </thead>
            <tbody>
              {riskRails.map((r) => (
                <tr key={r.rail} className="border-t border-white/[0.14] align-top max-md:block max-md:py-4 md:align-middle">
                  <th scope="row" className="py-3.5 pr-6 font-bold text-white max-md:block max-md:py-0">
                    <span className="flex items-center gap-3">
                      <BrandIcon rail={r.rail} size={32} />
                      {r.name}
                    </span>
                  </th>
                  {[
                    ['What you need', r.needs],
                    ['Processor approval', r.approval],
                    ['Can a buyer reverse it?', r.reverse],
                  ].map(([label, value]) => (
                    <td key={label} className="py-3.5 pr-6 text-zinc-300 max-md:flex max-md:justify-between max-md:gap-6 max-md:py-0 max-md:pr-0 max-md:pt-2 max-md:text-right">
                      <span aria-hidden="true" className="shrink-0 text-zinc-500 md:hidden">
                        {label}
                      </span>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          <p className="mt-8 max-w-3xl text-[15px] leading-relaxed text-zinc-400">
            Your business has to be legal where you and your buyer are. Weapons, controlled drugs, stolen goods and schemes
            that take money without delivering are{' '}
            <Link to="/legal/terms" className="font-medium text-violet-300 underline underline-offset-4">
              not allowed
            </Link>
            . To compare this with a merchant account, read{' '}
            <Link to="/blog/high-risk-payment-gateway" className="font-medium text-violet-300 underline underline-offset-4">
              our guide to high-risk payment gateways
            </Link>
            .
          </p>
        </div>
      </section>

      <section aria-labelledby="methods-title" className="bg-ink-800">
        <div className="container-page grid gap-10 py-16 sm:py-24 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <div>
            <h2 id="methods-title" className={heading}>
              33 methods, plus your own
            </h2>
            <p className="mt-4 text-[17px] leading-relaxed text-zinc-400">
              Add up to five more yourself, such as M-Pesa, PIX or Orange Money, with your own steps and logo.
            </p>
            <Link to="/payments" className="mt-5 inline-block rounded font-semibold text-violet-300 underline underline-offset-4">
              What each one needs
            </Link>
          </div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-x-3 gap-y-5">
            {paymentMethods.map((m) => (
              <li key={m.rail} className="flex flex-col items-center gap-2 text-center text-[12px] font-medium leading-tight text-zinc-300">
                <BrandIcon rail={m.rail} size={48} />
                {m.rail === 'manual' ? 'Your own' : m.name}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="dash-title">
        <div className="container-page pt-16 sm:pt-24">
          <h2 id="dash-title" className={`max-w-3xl ${heading}`}>
            One dashboard for every way you are paid
          </h2>
          <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-zinc-400">
            Your balance, your orders and the ones waiting for you, in any browser. There is nothing to install.
          </p>
          <div className="mt-10 overflow-hidden rounded-xl border border-white/[0.14] shadow-lift">
            <Shot name="app-overview" alt="The MethodePay overview: wallet balance, revenue chart and orders to check" sizes="(min-width: 1280px) 1216px, 94vw" />
          </div>
          <p className="mt-3 text-sm text-zinc-500">Every screen on this page is the real product, shown with a demo store and sample data.</p>
        </div>
      </section>

      {tour.map((group, i) => (
        <Tour key={group.id} group={group} flip={i % 2 === 1} />
      ))}

      <section aria-label="Also included" className="container-page pt-16 sm:pt-24">
        <p className="border-y border-white/[0.14] py-6 text-[17px] leading-relaxed text-zinc-300">
          <strong className="font-bold text-white">Also in every plan:</strong> {alsoIncluded.join(', ').toLowerCase().replace('telegram', 'Telegram').replace(' ip ', ' IP ').replace('csv', 'CSV')}.
        </p>
      </section>

      <section id="designs" aria-labelledby="designs-title" className="scroll-mt-16">
        <div className="container-page py-16 sm:py-24">
          <h2 id="designs-title" className={heading}>
            Six checkouts to choose from
          </h2>
          <p className="mb-10 mt-4 max-w-2xl text-[17px] leading-relaxed text-zinc-400">
            Set your colours, logo and font once. Change the design later and keep every setting.
          </p>
          <Designs />
        </div>
      </section>

      <section aria-labelledby="price-title" className="bg-ink-800">
        <div className="container-page py-16 sm:py-24">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 id="price-title" className={heading}>
                A flat price, not a share of your sales
              </h2>
              <p className="mt-4 text-[17px] text-zinc-400">Build and preview for free. Choose a plan when you want to take payments.</p>
            </div>
            <BillingToggle billing={billing} setBilling={setBilling} />
          </div>
          <PlanGrid billing={billing} compact />
        </div>
      </section>

      <section aria-labelledby="blog-title" className="container-page py-16 sm:py-24">
        <div className="grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <div>
            <h2 id="blog-title" className={heading}>
              From the blog
            </h2>
            <Link to="/blog" className="mt-5 inline-block rounded font-semibold text-violet-300 underline underline-offset-4">
              All articles
            </Link>
          </div>
          <article>
            <h3 className="text-2xl font-extrabold leading-tight sm:text-3xl">
              <Link to={`/blog/${latest.slug}`} className="rounded text-white underline-offset-4 hover:underline">
                {latest.title}
              </Link>
            </h3>
            <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-zinc-400">{latest.excerpt}</p>
            <p className="mt-4 text-sm text-zinc-500">
              <time dateTime={latest.date}>{formatDate(latest.date)}</time>, {latest.readingTime} minute read
            </p>
          </article>
        </div>
      </section>

      <section aria-labelledby="faq-title" className="container-page">
        <div className="grid gap-8 border-t border-white/[0.14] pt-16 sm:pt-24 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <h2 id="faq-title" className={heading}>
            Questions merchants ask
          </h2>
          <Faq items={homeFaqs} />
        </div>
      </section>

      <CtaBand />
    </>
  )
}
