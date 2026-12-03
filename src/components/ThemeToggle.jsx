import { useEffect, useState } from 'react'

const current = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark')

/**
 * Light / dark switch. The initial theme is set before paint by the inline
 * script in index.html. Which icon shows is pure CSS on [data-theme], so the
 * server HTML and the first client render are identical whatever the theme.
 */
export default function ThemeToggle({ className = '' }) {
  const [theme, setTheme] = useState(null)

  useEffect(() => setTheme(current()), [])

  function toggle() {
    const next = current() === 'dark' ? 'light' : 'dark'
    document.documentElement.setAttribute('data-theme', next)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'light' ? '#fafaf6' : '#070a0c')
    try {
      localStorage.setItem('mp-theme', next)
    } catch {
      // Private mode: the choice simply lasts for this visit.
    }
    setTheme(next)
  }

  const label = theme ? `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode` : 'Switch colour theme'

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={`theme-toggle relative inline-flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.08] ${className}`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" className="icon-sun absolute">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
      </svg>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="icon-moon absolute">
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
      </svg>
    </button>
  )
}
