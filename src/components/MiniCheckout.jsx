// Colours match lookOf() in platform/src/lib/link-draft.ts.
export const THEMES = {
  dark: { accent: '#00ffa3', page: '#12101f', card: '#1a1c28', text: '#ffffff' },
  light: { accent: '#0b7a55', page: '#eef3f0', card: '#ffffff', text: '#12211b' },
}

const readable = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#06140f' : '#ffffff'
}

/** A small drawing of the checkout that follows what the visitor picks. */
export default function MiniCheckout({ theme, accent, heading, title, price, image, description, asks = [] }) {
  const t = THEMES[theme]
  const main = accent || t.accent
  const line = `${t.text}2e`
  return (
    <div className="mt-4 rounded-xl p-3" style={{ background: t.page, color: t.text }}>
      {heading ? <p className="mb-2 line-clamp-2 break-words text-sm font-bold leading-snug">{heading}</p> : null}
      <div className="rounded-lg p-3" style={{ background: t.card, border: `1px solid ${line}` }}>
        {image ? <img src={image} alt="" className="mb-2.5 h-24 w-full rounded-md object-cover" /> : null}
        <p className="line-clamp-2 break-words text-[13px] font-semibold leading-snug">{title}</p>
        <p className="mt-0.5 break-words text-lg font-extrabold leading-tight">{price}</p>
        {description ? <p className="mt-1 line-clamp-2 break-words text-xs leading-snug opacity-75">{description}</p> : null}
        {asks.length ? (
          <ul className="mt-2.5 space-y-1.5">
            {asks.slice(0, 5).map((a, i) => (
              <li key={i} className="truncate rounded px-2 py-1 text-xs" style={{ border: `1px solid ${line}` }}>
                {a.label}
                {a.required ? <span aria-label="required"> *</span> : null}
              </li>
            ))}
            {asks.length > 5 ? <li className="text-xs opacity-75">and {asks.length - 5} more</li> : null}
          </ul>
        ) : null}
        <p className="mt-2.5 break-words rounded-md px-2 py-1.5 text-center text-xs font-bold" style={{ background: main, color: readable(main) }}>
          Pay {price}
        </p>
      </div>
    </div>
  )
}
