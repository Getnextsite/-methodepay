import Link from 'next/link';
import type { Metadata } from 'next';
import { readResetToken } from '@/lib/password-reset';
import { resetPasswordAction } from '../../reset-actions';
import { AuthForm } from '../../form';

// The address is the key, so it is never passed on to another site.
export const metadata: Metadata = { title: 'Choose a new password', referrer: 'no-referrer', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function ResetPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const user = await readResetToken(token);

  if (!user) {
    return (
      <div className="card p-7">
        <h1 className="text-xl font-semibold text-white">This link no longer works</h1>
        <p className="mt-1.5 text-sm text-ink-300">Links work once, for 30 minutes. Ask for a new one and use the latest email.</p>
        <Link href="/forgot" className="btn-primary mt-6 w-full">
          Get a new link
        </Link>
      </div>
    );
  }

  return (
    <div className="card p-7">
      <h1 className="text-xl font-semibold text-white">Choose a new password</h1>
      <p className="mt-1.5 text-sm text-ink-300">
        For {user.email}. You will be signed out on every other device.
        {user.totpEnabledAt ? ' You will still need the code from your authenticator app.' : ''}
      </p>
      <AuthForm action={resetPasswordAction} submitLabel="Save and sign in">
        <input type="hidden" name="token" value={token} />
        {/* Tells a password manager which account to update. */}
        <input type="email" name="username" value={user.email} autoComplete="username" readOnly hidden />
        <div>
          <label className="label" htmlFor="password">
            New password
          </label>
          <input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} className="input" aria-describedby="password-hint" />
          <p id="password-hint" className="mt-1.5 text-xs text-ink-400">
            At least 10 characters.
          </p>
        </div>
        <div>
          <label className="label" htmlFor="confirm">
            Repeat it
          </label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={10} maxLength={200} className="input" />
        </div>
      </AuthForm>
    </div>
  );
}
