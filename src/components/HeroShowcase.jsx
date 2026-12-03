import BrandIcon from './BrandIcon.jsx'
import Shot from './Shot.jsx'
import { Check } from './Icons.jsx'

/** Browser-style frame around a capture. */
export function Frame({ url, children, className = '' }) {
  return (
    <div className={`overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0b0f14] shadow-lift ${className}`}>
      <div className="flex items-center gap-3 border-b border-pure/10 bg-pure/[0.04] px-4 py-2.5" aria-hidden="true">
        <span className="flex gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
        </span>
        <span className="mx-auto flex min-w-0 max-w-[300px] flex-1 items-center gap-2 rounded-lg border border-pure/10 bg-pure/[0.04] px-3 py-1 font-mono text-[10.5px] text-[#9aa6a1]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" />
          <span className="truncate">{url}</span>
        </span>
        <span className="w-10" />
      </div>
      {children}
    </div>
  )
}

/**
 * Hero visual: the real hosted checkout a buyer sees, with two small cards
 * showing what happens next. Static on purpose: nothing here animates forever.
 */
export default function HeroShowcase() {
  return (
    <div className="relative mx-auto w-full max-w-[460px] lg:mr-0">
      <Frame url="pay.methodepay.com/c/atlas-digital">
        <Shot
          name="checkout-card"
          alt="A MethodePay hosted checkout: order summary, buyer details and the payment methods on offer."
          sizes="(min-width: 1024px) 460px, 92vw"
          priority
        />
      </Frame>

      <div
        aria-hidden="true"
        className="absolute -left-6 bottom-[30%] hidden w-[250px] rounded-2xl border border-white/[0.12] bg-[rgb(var(--solid))] p-4 shadow-lift sm:block lg:-left-16"
      >
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-success/15 text-success">
            <Check width={16} height={16} />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-bold text-white">Payment received</span>
            <span className="block text-[11.5px] text-zinc-400">Atlas Pro · annual licence</span>
          </span>
        </div>
        <div className="mt-3 flex items-baseline justify-between border-t border-white/[0.08] pt-3">
          <span className="font-display text-2xl font-bold tracking-tight text-white">$129.00</span>
          <span className="text-[11px] font-semibold text-success">Code sent in 2s</span>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="absolute -right-4 bottom-[8%] hidden items-center gap-2.5 rounded-full border border-white/[0.12] bg-[rgb(var(--solid))] py-2 pl-2 pr-4 shadow-lift sm:flex lg:-right-10"
      >
        <BrandIcon rail="whatsapp" size={28} />
        <span className="text-[12px] font-semibold text-zinc-200">New order via WhatsApp</span>
      </div>
    </div>
  )
}
