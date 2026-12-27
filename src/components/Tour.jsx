import { useState } from 'react'
import Shot from './Shot.jsx'

const frame = 'overflow-hidden rounded-xl border border-white/[0.14]'

/**
 * One group of features: every feature is readable in the list, and the one
 * that is chosen shows its screen. On phones the screen opens under its text.
 */
export default function Tour({ group, flip = false }) {
  const [active, setActive] = useState(0)
  const current = group.items[active]

  return (
    <section id={group.id} aria-labelledby={`${group.id}-title`} className={`scroll-mt-16 ${flip ? 'bg-ink-800' : ''}`}>
      <div className="container-page grid gap-x-12 gap-y-8 py-16 sm:py-24 lg:grid-cols-12">
        <div className={`lg:col-span-4 ${flip ? 'lg:order-2' : ''}`}>
          <h2 id={`${group.id}-title`} className="text-3xl font-extrabold leading-[1.08] text-white sm:text-4xl">
            {group.title}
          </h2>
          <p className="mt-4 text-[17px] leading-relaxed text-zinc-400">{group.intro}</p>

          <ul className="mt-8">
            {group.items.map((item, i) => {
              const on = i === active
              return (
                <li key={item.shot} className="border-t border-white/[0.14] last:border-b">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setActive(i)}
                    className={`block w-full py-4 text-left transition-[padding] duration-200 motion-reduce:transition-none ${on ? 'border-l-4 border-note pl-4' : 'hover:pl-1.5'}`}
                  >
                    <span className="flex flex-wrap items-baseline gap-x-3 text-[17px] font-bold text-white">
                      {item.title}
                      {item.plan ? <span className="text-[13px] font-medium text-zinc-500">{item.plan} plan</span> : null}
                    </span>
                    <span className={`mt-1.5 text-[15px] leading-relaxed text-zinc-400 ${on ? 'block' : 'hidden'}`}>{item.body}</span>
                  </button>
                  {on ? (
                    <div className={`mb-5 mt-3 lg:hidden ${frame}`}>
                      {/* the dashboard menu is pushed out of view, so the text stays readable */}
                      <Shot name={item.shot} alt={`${item.title} in the MethodePay dashboard`} sizes="118vw" className="!w-[125%] max-w-none -translate-x-[20%]" />
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>

        <div className={`hidden lg:col-span-8 lg:block ${flip ? 'lg:order-1' : ''}`}>
          <div className={`sticky top-24 shadow-lift ${frame}`}>
            <Shot key={current.shot} name={current.shot} alt={`${current.title} in the MethodePay dashboard`} sizes="(min-width: 1280px) 800px, 64vw" />
          </div>
        </div>
      </div>
    </section>
  )
}
