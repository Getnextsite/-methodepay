import useSeo from '../lib/useSeo.js'
import Designs from '../components/Designs.jsx'
import Shot from '../components/Shot.jsx'
import CtaBand from '../components/CtaBand.jsx'
import BrandIcon from '../components/BrandIcon.jsx'
import { featureGroups, paymentMethods } from '../data/site.js'

const SHOTS = {
  payments: ['app-methods', 'Payment methods with their switches in the MethodePay dashboard'],
  automation: ['app-recovery', 'Abandoned checkouts and the reminders sent to buyers'],
  admin: ['app-overview', 'The MethodePay overview: wallet balance, revenue chart and orders to check'],
}

export default function Features() {
  useSeo({
    title: 'Features',
    description:
      '33 payment methods plus your own, six checkout designs, a live design editor, instant delivery and Telegram alerts. Hosted, with nothing to install.',
    path: '/features',
  })

  return (
    <>
      <header className="bg-pine text-pure">
        <div className="container-page pb-14 pt-12 sm:pb-20 sm:pt-20">
          <h1 className="max-w-4xl text-4xl font-extrabold leading-[1.05] sm:text-6xl">Everything between "I want it" and "paid"</h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-pure/85">
            A checkout, the payment methods that work in your market, and the follow-up that manual payments usually leave
            to you.
          </p>
          <nav aria-label="Feature sections" className="mt-8 flex flex-wrap gap-x-7 gap-y-3">
            {featureGroups.map((g) => (
              <a key={g.id} href={`#${g.id}`} className="rounded font-semibold text-pure underline decoration-note decoration-2 underline-offset-8 hover:decoration-pure">
                {g.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      {featureGroups.map((group, i) => (
        <section key={group.id} id={group.id} className={`scroll-mt-16 ${i % 2 ? 'bg-ink-800' : ''}`}>
          <div className="container-page py-16 sm:py-24">
            <h2 className="max-w-3xl text-3xl font-extrabold leading-[1.08] text-white sm:text-4xl">{group.headline}</h2>
            <p className="lead mt-4 max-w-3xl">{group.intro}</p>
            {group.id === 'design' ? (
              <div className="mt-10">
                <Designs />
              </div>
            ) : (
              <div className="mt-10 overflow-hidden rounded-xl border border-white/[0.14] shadow-lift">
                <Shot name={SHOTS[group.id][0]} alt={SHOTS[group.id][1]} sizes="(min-width: 1152px) 1088px, 94vw" />
              </div>
            )}
            <dl className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((item) => (
                <div key={item.title}>
                  <dt className="text-[17px] font-bold text-white">{item.title}</dt>
                  <dd className="mt-1.5 text-[15px] leading-relaxed text-zinc-400">{item.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      ))}

      <section className="container-page py-16 sm:py-24">
        <h2 className="text-3xl font-extrabold leading-[1.08] text-white sm:text-4xl">Every payment method</h2>
        <ul className="mt-10 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {paymentMethods.map((m) => (
            <li key={m.name} className="flex items-center gap-3.5">
              <BrandIcon rail={m.rail} size={44} />
              <span>
                <span className="block text-[15px] font-bold text-white">{m.name}</span>
                <span className="block text-sm text-zinc-500">{m.short}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <CtaBand />
    </>
  )
}
