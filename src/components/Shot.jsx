import shots from '../data/shots.json'

/**
 * A product screenshot with a responsive srcset built by scripts/images.mjs.
 * Width and height are always set, so the space is reserved before it loads.
 */
export default function Shot({ name, alt, sizes = '100vw', priority = false, className = '' }) {
  const meta = shots[name]
  if (!meta) throw new Error(`Unknown screenshot "${name}" — run npm run images`)
  const srcSet = meta.widths
    .map((w) => `/shots/${name}${w === meta.width ? '' : `-${w}`}.webp ${w}w`)
    .join(', ')
  return (
    <img
      src={`/shots/${name}${meta.widths.length > 1 ? `-${meta.widths[Math.min(1, meta.widths.length - 1)]}` : ''}.webp`}
      srcSet={srcSet}
      sizes={sizes}
      width={meta.width}
      height={meta.height}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchpriority={priority ? 'high' : undefined}
      decoding="async"
      className={`block h-auto w-full ${className}`}
    />
  )
}
