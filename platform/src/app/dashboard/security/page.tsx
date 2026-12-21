import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import QRCode from 'qrcode';
import { SESSION_COOKIE, requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { decryptSecret, sha256 } from '@/lib/crypto';
import { otpauthUrl } from '@/lib/totp';
import { isPlatformAdminId } from '@/lib/platform-access';
import { Banner, Field, PageHeader, Section } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { CodesForm } from './codes-form';
import {
  cancelTwoFactorSetupAction,
  changePasswordAction,
  confirmTwoFactorAction,
  disableTwoFactorAction,
  regenerateRecoveryCodesAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  startTwoFactorSetupAction,
} from './actions';

export const metadata: Metadata = { title: 'Security' };
export const dynamic = 'force-dynamic';

function device(ua: string | null) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

const when = (d: Date) => d.toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';

export default async function SecurityPage() {
  const me = await requireUser();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const currentHash = token ? sha256(token) : null;
  const sessions = await prisma.session.findMany({
    where: { userId: user.id, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });

  const enabled = Boolean(user.totpEnabledAt);
  const pendingSecret = !enabled && user.totpSecretEnc ? decryptSecret(user.totpSecretEnc) : '';
  const qr = pendingSecret ? await QRCode.toDataURL(otpauthUrl(pendingSecret, user.email), { margin: 1, width: 200 }) : '';
  const others = sessions.filter((s) => s.tokenHash !== currentHash).length;

  return (
    <div className="space-y-6">
      <PageHeader title="Security" description="Your own sign-in: password, two-factor authentication and where you are signed in. These settings follow you across every store you belong to." />

      {isPlatformAdminId(user.id) && !enabled ? <Banner tone="warn">Turn on two-factor sign-in to open the platform screens.</Banner> : null}

      <Section
        title="Two-factor authentication"
        description="After your password, MethodePay also asks for a code from an authenticator app such as Google Authenticator, 1Password or Authy."
      >
        {enabled ? (
          <div className="space-y-6">
            <p className="flex items-center gap-2 text-sm text-ink-200">
              <span className="inline-flex rounded-full border border-mint/40 bg-mint/10 px-2.5 py-0.5 text-xs font-medium text-mint">On</span>
              Since {when(user.totpEnabledAt!)} · {user.totpRecoveryHashes.length} recovery code{user.totpRecoveryHashes.length === 1 ? '' : 's'} left
            </p>
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold text-white">New recovery codes</h3>
                <p className="mb-3 mt-1 text-[13px] text-ink-400">Replaces your old codes. Enter a code from your app to confirm.</p>
                <CodesForm action={regenerateRecoveryCodesAction} submitLabel="Generate new codes">
                  <Field label="Authenticator code" htmlFor="regen-code">
                    <input id="regen-code" name="code" required autoComplete="one-time-code" inputMode="numeric" maxLength={8} className="input !w-44 font-mono" />
                  </Field>
                </CodesForm>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">Turn off</h3>
                <p className="mb-3 mt-1 text-[13px] text-ink-400">Your account will be protected by your password alone.</p>
                <ActionForm action={disableTwoFactorAction}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Password" htmlFor="off-password">
                      <input id="off-password" name="password" type="password" required autoComplete="current-password" className="input" />
                    </Field>
                    <Field label="Code or recovery code" htmlFor="off-code">
                      <input id="off-code" name="code" required autoComplete="one-time-code" maxLength={40} className="input font-mono" />
                    </Field>
                  </div>
                  <SubmitButton variant="danger" confirm="Turn off two-factor sign-in?">
                    Turn off two-factor
                  </SubmitButton>
                </ActionForm>
              </div>
            </div>
          </div>
        ) : pendingSecret ? (
          <div className="grid gap-6 md:grid-cols-[auto_1fr]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR code to add MethodePay to your authenticator app" width={180} height={180} className="rounded-xl border border-ink-600 bg-[#fff] p-2" />
            <div className="space-y-4">
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-200">
                <li>Open your authenticator app and add an account.</li>
                <li>Scan the QR code, or type this key: <code className="break-all rounded bg-ink-900 px-1.5 py-0.5 font-mono text-[12.5px] text-white">{pendingSecret.match(/.{1,4}/g)?.join(' ')}</code></li>
                <li>Enter the 6-digit code the app shows.</li>
              </ol>
              <CodesForm action={confirmTwoFactorAction} submitLabel="Turn on two-factor">
                <Field label="6-digit code" htmlFor="setup-code">
                  <input id="setup-code" name="code" required autoComplete="one-time-code" inputMode="numeric" maxLength={8} className="input !w-44 font-mono tracking-widest" />
                </Field>
              </CodesForm>
              <form action={cancelTwoFactorSetupAction}>
                <button type="submit" className="text-[13px] text-ink-400 hover:text-white">
                  Cancel setup
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="flex items-center gap-2 text-sm text-ink-200">
              <span className="inline-flex rounded-full border border-ink-500 bg-ink-700/60 px-2.5 py-0.5 text-xs font-medium text-ink-300">Off</span>
              Anyone with your password can sign in.
            </p>
            <form action={startTwoFactorSetupAction}>
              <button type="submit" className="btn-primary">
                Set up two-factor
              </button>
            </form>
          </div>
        )}
      </Section>

      <Section title="Password" description="Changing it signs you out everywhere else.">
        <ActionForm action={changePasswordAction} className="grid max-w-2xl gap-4 sm:grid-cols-3">
          <Field label="Current password" htmlFor="current">
            <input id="current" name="current" type="password" required autoComplete="current-password" className="input" />
          </Field>
          <Field label="New password" htmlFor="next" hint="At least 10 characters.">
            <input id="next" name="next" type="password" required minLength={10} autoComplete="new-password" className="input" />
          </Field>
          <Field label="Repeat new password" htmlFor="confirm">
            <input id="confirm" name="confirm" type="password" required minLength={10} autoComplete="new-password" className="input" />
          </Field>
          <div className="sm:col-span-3">
            <SubmitButton>Change password</SubmitButton>
          </div>
        </ActionForm>
      </Section>

      <Section
        title="Where you are signed in"
        description="Sign out of anything you do not recognise."
        footer={
          others > 0 ? (
            <form action={revokeOtherSessionsAction}>
              <button type="submit" className="btn-ghost">
                Sign out of {others} other session{others === 1 ? '' : 's'}
              </button>
            </form>
          ) : undefined
        }
      >
        <ul className="divide-y divide-ink-600">
          {sessions.map((s) => {
            const current = s.tokenHash === currentHash;
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    {device(s.userAgent)}
                    {current ? <span className="ml-2 rounded-md bg-ink-700 px-1.5 text-[11px] font-medium text-ink-300">This device</span> : null}
                  </p>
                  <p className="text-xs text-ink-400">
                    {s.ip ?? 'Unknown IP'} · signed in {when(s.createdAt)}
                  </p>
                </div>
                {!current ? (
                  <form action={revokeSessionAction}>
                    <input type="hidden" name="id" value={s.id} />
                    <button type="submit" className="btn-ghost !py-1.5 !text-xs">
                      Sign out
                    </button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Section>
      <p className="text-xs text-ink-400">
        Your user ID: <code className="font-mono">{user.id}</code>
      </p>
    </div>
  );
}
