export default function Logo({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
        <rect width="64" height="64" rx="13" fill="#f8cb46" />
        <path d="M14 45V19h7l11 16 11-16h7v26h-7V31l-8 12h-6l-8-12v14z" fill="#0b2a22" />
      </svg>
      <span className="wide text-[17px] font-extrabold">
        MethodePay
      </span>
    </span>
  )
}
