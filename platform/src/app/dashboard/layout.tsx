import Link from 'next/link';
import { requireTenant } from '@/lib/tenancy';
import { entitlementsFor } from '@/lib/entitlements';
import { takesPayments } from '@/lib/receiving';
import { prisma } from '@/lib/db';
import { isPlatformAdminId } from '@/lib/platform-access';
import { Icon } from '@/components/dash-icons';
import { signOutAction } from '../(auth)/actions';
import { Brand, MobileNav, NavLinks } from './nav';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const tenant = await requireTenant();
  const ent = entitlementsFor(tenant.account);

  const awaiting = await prisma.order.count({
    where: { accountId: tenant.account.id, status: 'AWAITING_VERIFICATION' },
  });

  const trialDaysLeft = tenant.account.trialEndsAt
    ? Math.ceil((tenant.account.trialEndsAt.getTime() - Date.now()) / 86_400_000)
    : null;
  const initials = (tenant.user.name || tenant.user.email)
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  const plan = tenant.account.planTier;

  const open = takesPayments(tenant.account);
  const planNote =
    plan === 'FREE'
      ? open && trialDaysLeft !== null && trialDaysLeft > 0
        ? `${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left to choose a plan`
        : 'Choose a plan'
      : plan !== 'AGENCY'
        ? `Upgrade to ${plan === 'PROFESSIONAL' ? 'Agency' : 'Professional'}`
        : null;

  const footer = (
    <div className="space-y-2">
      {isPlatformAdminId(tenant.user.id) ? (
        <Link href="/platform" className="block rounded-lg px-2.5 py-1.5 text-[13px] text-ink-300 hover:bg-ink-850 hover:text-white">
          Admin: all merchants
        </Link>
      ) : null}
      {planNote ? (
        <Link
          href="/dashboard/billing"
          className="block rounded-xl border border-ink-600 bg-ink-900 px-3 py-2.5 transition-colors hover:border-ink-500"
        >
          <span className="flex items-center gap-2 text-[13px] font-medium text-white">
            <Icon.sparkle className="h-4 w-4 text-[#0f3b33]" />
            {planNote}
          </span>
          <span className="mt-0.5 block pl-6 text-xs text-ink-400">
            {plan === 'FREE' ? open ? 'To keep taking payments' : 'To start receiving money' : 'More stores, seats and rails'}
          </span>
        </Link>
      ) : null}
      <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e6f2ec] text-xs font-semibold text-[#0f3b33]">
          {initials || 'M'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-white">{tenant.account.name}</span>
          <span className="block truncate text-xs text-ink-400">{tenant.user.email}</span>
        </span>
        <form action={signOutAction}>
          <button
            type="submit"
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-400 transition-colors hover:bg-ink-850 hover:text-white"
            aria-label="Sign out"
            title="Sign out"
          >
            <Icon.logout className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="theme-light min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="hidden border-r border-ink-600 bg-[#fff] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center justify-between px-5 pb-4 pt-5">
          <Brand />
          <span className="rounded-md bg-ink-700 px-1.5 text-[11px] font-medium leading-5 text-ink-300">{ent.label}</span>
        </div>
        <div className="flex-1 overflow-y-auto pb-4">
          <NavLinks awaiting={awaiting} />
        </div>
        <div className="border-t border-ink-600 p-3">{footer}</div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-ink-600 bg-[#fff]/85 backdrop-blur supports-[backdrop-filter]:bg-[#fff]/75">
          <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-3 px-4 lg:px-8">
            <MobileNav awaiting={awaiting} footer={footer} />
            <div className="lg:hidden">
              <Brand />
            </div>
            <form action="/dashboard/orders" role="search" className="ml-auto hidden w-full max-w-sm sm:block lg:ml-0">
              <label className="flex h-9 items-center gap-2 rounded-lg border border-ink-600 bg-ink-900 px-3 text-ink-400 transition-colors focus-within:border-ink-500 focus-within:bg-[#fff]">
                <Icon.search className="h-4 w-4 shrink-0" />
                <input
                  name="q"
                  placeholder="Search orders by buyer, email or reference"
                  aria-label="Search orders"
                  className="w-full bg-transparent text-[13px] text-white outline-none placeholder:text-ink-400"
                />
              </label>
            </form>
            <div className="ml-auto flex items-center gap-1">
              <Link
                href="https://methodepay.com/docs"
                className="grid h-9 w-9 place-items-center rounded-lg text-ink-300 transition-colors hover:bg-ink-850 hover:text-white"
                aria-label="Help and documentation"
                title="Help"
              >
                <Icon.help className="h-[18px] w-[18px]" />
              </Link>
              <Link
                href="/dashboard/orders?status=AWAITING_VERIFICATION"
                className="relative grid h-9 w-9 place-items-center rounded-lg text-ink-300 transition-colors hover:bg-ink-850 hover:text-white"
                aria-label={awaiting ? `${awaiting} orders awaiting verification` : 'No orders awaiting verification'}
                title="Awaiting verification"
              >
                <Icon.bell className="h-[18px] w-[18px]" />
                {awaiting ? (
                  <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#d92d20] px-1 text-[10px] font-semibold tabular-nums text-[#fff] ring-2 ring-[#fff]">
                    {awaiting > 99 ? '99+' : awaiting}
                  </span>
                ) : null}
              </Link>
              <Link
                href="/dashboard/team"
                className="ml-1 grid h-8 w-8 place-items-center rounded-full bg-[#0f3b33] text-xs font-semibold text-[#fff]"
                aria-label="Your account"
                title={tenant.user.email}
              >
                {initials || 'M'}
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-6 lg:px-8 lg:pt-8">{children}</main>
      </div>
    </div>
  );
}
