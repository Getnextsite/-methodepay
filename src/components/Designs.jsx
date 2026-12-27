import { useState } from 'react'
import { checkoutDesigns } from '../data/site.js'
import Shot from './Shot.jsx'

const shotOf = (d) => `checkout-${d.name.toLowerCase()}`

/** The six checkout designs: small captures to choose from, one shown large. */
export default function Designs() {
  const [active, setActive] = useState(0)
  const design = checkoutDesigns[active]

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <figure className="min-w-0">
        <div className="aspect-[4/3] overflow-hidden rounded-xl border border-white/[0.14] sm:aspect-[16/11]">
          <Shot key={design.name} name={shotOf(design)} alt={`The ${design.name} checkout design with a demo product`} sizes="(min-width: 1024px) 800px, 94vw" className="!h-full object-cover object-top" />
        </div>
        <figcaption className="mt-4 text-[17px] leading-relaxed text-zinc-400">
          <strong className="font-bold text-white">{design.name}.</strong> {design.blurb}
        </figcaption>
      </figure>

      <ul className="grid grid-cols-3 gap-3 lg:grid-cols-2 lg:content-start">
        {checkoutDesigns.map((d, i) => (
          <li key={d.name}>
            <button type="button" aria-pressed={i === active} onClick={() => setActive(i)} className="block w-full text-left">
              <span className={`block aspect-[4/3] overflow-hidden rounded-lg border-2 ${i === active ? 'border-note' : 'border-white/[0.14] hover:border-white/50'}`}>
                <Shot name={shotOf(d)} alt="" sizes="150px" className="!h-full object-cover object-top" />
              </span>
              <span className={`mt-1.5 block text-sm font-semibold ${i === active ? 'text-white' : 'text-zinc-400'}`}>{d.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
