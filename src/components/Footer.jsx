import { Link } from 'react-router-dom'
import Logo from './Logo.jsx'
import { openCookieSettings } from './CookieConsent.jsx'

const columns = [
  {
    title: 'Product',
    links: [
      { to: '/features', label: 'Features' },
      { to: '/features#design', label: 'Checkout designs' },
      { to: '/features#automation', label: 'Automation' },
      { to: '/pricing', label: 'Pricing' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { to: '/payments', label: 'Payment methods' },
      { to: '/blog', label: 'Blog' },
      { to: '/docs', label: 'Documentation' },
      { to: '/docs#sign-up', label: 'Getting started' },
      { to: '/contact', label: 'Support' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { to: '/legal/terms', label: 'Terms of Service' },
      { to: '/legal/privacy', label: 'Privacy Policy' },
      { to: '/legal/cookies', label: 'Cookie Policy' },
      { to: '/legal/refunds', label: 'Refund Policy' },
      { to: '/contact', label: 'Contact' },
    ],
  },
]

/**
 * A handful of rails linked by name from the footer.
 *
 * Internal links are how these pages get crawled at all — a sitemap invites a
 * crawler, a link is what actually carries authority to the page.
 */
const railLinks = [
  { to: '/payments/stripe', label: 'Stripe' },
  { to: '/payments/crypto', label: 'Crypto' },
  { to: '/payments/whatsapp', label: 'WhatsApp' },
  { to: '/payments/bank-transfer', label: 'Bank transfer' },
  { to: '/payments/western-union', label: 'Western Union' },
  { to: '/payments/amazon-gift-card', label: 'Amazon gift card' },
]

export default function Footer() {
  return (
    <footer className="bg-pine text-pure">
      <div className="container-page py-14">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-pure/75">
              A hosted checkout for merchants card processors turn away. 33 payment methods plus your
              own, and no cut of your sales.
            </p>
          </div>

          {columns.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h2 className="text-sm font-bold text-pure">
                {col.title}
              </h2>
              <ul className="mt-4 space-y-2.5">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link
                      to={l.to}
                      className="rounded text-sm text-pure/75 transition hover:text-pure"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 h-px bg-pure/15" />

        <nav aria-label="Payment methods" className="mt-6">
          <h2 className="text-sm font-bold text-pure">
            Ways to get paid
          </h2>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
            {railLinks.map((l) => (
              <li key={l.to}>
                <Link to={l.to} className="text-xs text-pure/75 transition hover:text-pure">
                  {l.label}
                </Link>
              </li>
            ))}
            <li>
              <Link to="/payments" className="text-xs font-medium text-note hover:underline">
                All payment methods
              </Link>
            </li>
          </ul>
        </nav>

        <div className="mt-8 h-px bg-pure/15" />

        <div className="mt-6 flex flex-col gap-3 text-xs text-pure/70 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} MethodePay. All rights reserved.{' '}
            <button
              type="button"
              onClick={openCookieSettings}
              className="underline underline-offset-4 transition hover:text-pure"
            >
              Cookie settings
            </button>
          </p>
          <p>
            MethodePay is not affiliated with Stripe, PayPal or WooCommerce.
          </p>
        </div>
      </div>
    </footer>
  )
}
