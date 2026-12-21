import Link from 'next/link';
import type { Metadata } from 'next';
import { requirePlatformAdmin } from '@/lib/platform';
import { PlatformTabs } from './tabs';

export const metadata: Metadata = { title: 'Platform', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();
  return (
    <div className="theme-light min-h-screen">
      <header className="border-b border-ink-600 bg-[#fff]">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 lg:px-8">
          <span className="font-semibold text-white">MethodePay platform</span>
          <PlatformTabs />
          <Link href="/dashboard" className="ml-auto text-sm text-ink-300 hover:text-white">
            Back to your store
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-6 lg:px-8 lg:pt-8">{children}</main>
    </div>
  );
}
