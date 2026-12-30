'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/platform', label: 'Overview' },
  { href: '/platform/merchants', label: 'Merchants' },
  { href: '/platform/payments', label: 'Plan payments' },
  { href: '/platform/crypto', label: 'Crypto' },
  { href: '/platform/stores', label: 'Crypto by store' },
  { href: '/platform/sources', label: 'Blockchain sources' },
];

export function PlatformTabs() {
  const pathname = usePathname();
  const on = (href: string) => pathname === href || (href !== '/platform' && pathname.startsWith(`${href}/`));
  return (
    <nav aria-label="Platform" className="flex flex-wrap gap-1">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          // Opening Sources asks every blockchain source, so not before the click.
          prefetch={false}
          aria-current={on(t.href) ? 'page' : undefined}
          className={`rounded-lg px-2.5 py-1.5 text-sm ${on(t.href) ? 'bg-ink-700 font-medium text-white' : 'text-ink-300 hover:bg-ink-850 hover:text-white'}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
