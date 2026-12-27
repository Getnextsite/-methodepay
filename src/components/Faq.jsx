import { ChevronDown } from './Icons.jsx'

/** Questions that open in place. Native details, so they work without scripts. */
export default function Faq({ items, defaultOpenFirst = true }) {
  return (
    <div className="mx-auto w-full max-w-3xl border-b border-white/[0.14] lg:mx-0">
      {items.map((item, i) => (
        <details key={item.q} open={defaultOpenFirst && i === 0} className="group border-t border-white/[0.14]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-bold text-white [&::-webkit-details-marker]:hidden">
            {item.q}
            <ChevronDown className="shrink-0 text-zinc-500 transition-transform duration-200 group-open:rotate-180" />
          </summary>
          <p className="max-w-[68ch] pb-6 text-[16px] leading-relaxed text-zinc-400">{item.a}</p>
        </details>
      ))}
    </div>
  )
}
