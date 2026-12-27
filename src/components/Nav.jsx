import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import Logo from './Logo.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import { signInUrl, signUpUrl } from '../lib/appUrl.js'

const links = [
  { to: '/features', label: 'Features' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/payments', label: 'Payments' },
  { to: '/blog', label: 'Blog' },
  { to: '/docs', label: 'Docs' },
  { to: '/contact', label: 'Contact' },
]

export default function Nav() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => setOpen(false), [pathname])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <header
      className={`sticky top-0 z-50 border-b bg-pine text-pure transition-colors duration-200 ${
        scrolled && !open ? 'border-pure/10' : 'border-transparent'
      }`}
    >
      <nav className="container-page flex h-16 items-center justify-between" aria-label="Main">
        <Link to="/" className="rounded-lg" aria-label="MethodePay home">
          <Logo />
        </Link>

        <ul className="hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <li key={l.to}>
              <NavLink
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium tracking-tight transition ${
                    isActive
                      ? 'text-pure underline decoration-note decoration-2 underline-offset-8'
                      : 'text-pure/75 hover:text-pure'
                  }`
                }
              >
                {l.label}
              </NavLink>
            </li>
          ))}
        </ul>

        {/* The app is a separate deployment, so these are real URLs. */}
        <div className="hidden items-center gap-2.5 lg:flex">
          <ThemeToggle />
          <a href={signInUrl} className="btn border border-pure/30 !px-4 !py-2.5 text-pure hover:border-pure/70">
            Sign in
          </a>
          <a href={signUpUrl} className="btn-primary !px-4 !py-2.5">
            Start free
          </a>
        </div>

        <ThemeToggle className="ml-auto mr-2 lg:hidden" />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-pure/25 text-pure lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? 'Close menu' : 'Open menu'}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d={open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'}
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </nav>

      {open && (
        <div id="mobile-menu" className="border-t border-pure/10 bg-pine lg:hidden">
          <ul className="container-page flex flex-col py-3">
            {links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.to === '/'}
                  className={({ isActive }) =>
                    `block rounded-lg px-3 py-3 text-base font-medium ${
                      isActive ? 'text-pure' : 'text-pure/75'
                    }`
                  }
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
            <li className="mt-2 flex flex-col gap-2 px-1 pb-3">
              <a href={signInUrl} className="btn w-full border border-pure/30 text-pure hover:border-pure/70">
                Sign in
              </a>
              <a href={signUpUrl} className="btn-primary w-full">
                Start free
              </a>
            </li>
          </ul>
        </div>
      )}
    </header>
  )
}
