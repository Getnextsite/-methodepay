'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/components/dash-icons';

type Item = { href: string; label: string; icon: IconName; badgeKey?: 'awaiting'; tag?: string };

const GROUPS: { heading: string | null; items: Item[] }[] = [
  {
    heading: null,
    items: [
      { href: '/dashboard', label: 'Overview', icon: 'home' },
      { href: '/dashboard/orders', label: 'Orders', icon: 'orders', badgeKey: 'awaiting' },
      { href: '/dashboard/transactions', label: 'Transactions', icon: 'receipt' },
      { href: '/dashboard/crypto', label: 'Crypto payments', icon: 'bitcoin' },
      { href: '/dashboard/balance', label: 'Wallet balance', icon: 'wallet' },
      { href: '/dashboard/customers', label: 'Customers', icon: 'users' },
      { href: '/dashboard/products', label: 'Products', icon: 'box' },
      { href: '/dashboard/confirmations', label: 'Confirmations', icon: 'check' },
      { href: '/dashboard/links', label: 'Payment links', icon: 'link' },
      { href: '/dashboard/subscriptions', label: 'Subscriptions', icon: 'repeat' },
      { href: '/dashboard/coupons', label: 'Coupons', icon: 'tag' },
      { href: '/dashboard/recovery', label: 'Abandoned checkouts', icon: 'cart' },
    ],
  },
  {
    heading: 'Insights',
    items: [
      { href: '/dashboard/reports', label: 'Reports', icon: 'chart' },
      { href: '/dashboard/fraud', label: 'Fraud & risk', icon: 'shield' },
      { href: '/dashboard/monitoring', label: 'Provider status', icon: 'pulse' },
    ],
  },
  {
    heading: 'Checkout',
    items: [
      { href: '/dashboard/methods', label: 'Payment methods', icon: 'card' },
      { href: '/dashboard/wallets', label: 'Payout addresses', icon: 'bitcoin' },
      { href: '/dashboard/design', label: 'Checkout design', icon: 'palette' },
      { href: '/dashboard/domain', label: 'Checkout address', icon: 'link' },
      { href: '/dashboard/embed', label: 'Website embed', icon: 'code' },
      { href: '/dashboard/tracking', label: 'Ad tracking', icon: 'chart' },
      { href: '/dashboard/offers', label: 'Bump & upsell', icon: 'gift' },
      { href: '/dashboard/popups', label: 'Sales popups', icon: 'chat' },
    ],
  },
  {
    heading: 'Settings',
    items: [
      { href: '/dashboard/notifications', label: 'Notifications', icon: 'bell' },
      { href: '/dashboard/webhooks', label: 'Webhooks', icon: 'plug' },
      { href: '/dashboard/developers', label: 'Developers', icon: 'code' },
      { href: '/dashboard/team', label: 'Team', icon: 'users' },
      { href: '/dashboard/security', label: 'Security', icon: 'shield' },
      { href: '/dashboard/billing', label: 'Plan & billing', icon: 'receipt' },
    ],
  },
];

function isActive(pathname: string, href: string) {
  // Exact match for the index, prefix match for the rest, so
  // /dashboard/orders/abc keeps Orders highlighted.
  return href === '/dashboard' ? pathname === '/dashboard' : pathname === href || pathname.startsWith(`${href}/`);
}

export function NavLinks({ awaiting }: { awaiting: number }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Dashboard" className="px-3">
      {GROUPS.map((group, gi) => (
        <div key={group.heading ?? gi} className={gi ? 'mt-5' : ''}>
          {group.heading ? (
            <p className="px-2.5 pb-1.5 text-[11.5px] font-medium text-ink-400">{group.heading}</p>
          ) : null}
          <ul className="space-y-px">
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              const badge = item.badgeKey === 'awaiting' && awaiting > 0 ? awaiting : null;
              const I = Icon[item.icon];
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13.5px] transition-colors ${
                      active ? 'bg-ink-700 font-medium text-white' : 'text-ink-300 hover:bg-ink-850 hover:text-white'
                    }`}
                  >
                    <I className={`h-[17px] w-[17px] shrink-0 ${active ? 'text-[#0f3b33]' : 'text-ink-400 group-hover:text-ink-200'}`} />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.tag ? (
                      <span className="rounded-md border border-ink-600 px-1.5 text-[10.5px] font-medium leading-[18px] text-ink-400">
                        {item.tag}
                      </span>
                    ) : null}
                    {badge ? (
                      <span
                        className="grid h-5 min-w-5 place-items-center rounded-full bg-[#fef0c7] px-1.5 text-[11px] font-semibold tabular-nums text-[#93370d]"
                        aria-label={`${badge} awaiting verification`}
                      >
                        {badge}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Phone and tablet: a drawer that closes itself once you pick a page. */
export function MobileNav({ awaiting, footer }: { awaiting: number; footer: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="grid h-9 w-9 place-items-center rounded-lg border border-ink-600 bg-[#fff] text-ink-200 lg:hidden"
        aria-label="Open menu"
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      {/* Portalled: the sticky header's backdrop-filter would otherwise trap position:fixed. */}
      {open && typeof document !== 'undefined' ? createPortal(
        <div className="theme-light fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-[#101828]/40" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col overflow-y-auto border-r border-ink-600 bg-[#fff] pb-4 shadow-xl">
            <div className="flex items-center justify-between px-5 py-4">
              <Brand />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg text-ink-300 hover:bg-ink-850"
                aria-label="Close menu"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <NavLinks awaiting={awaiting} />
            <div className="mt-auto px-3 pt-6">{footer}</div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}

export function Brand() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5">
      <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#0f3b33] text-[13px] font-bold text-[#fff]">M</span>
      <span className="text-[15px] font-semibold tracking-tight text-white">MethodePay</span>
    </Link>
  );
}
