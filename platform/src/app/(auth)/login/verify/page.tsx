import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { pendingTwoFactorUser } from '@/lib/two-factor';
import { verifyTwoFactorAction } from '../../actions';
import { AuthForm } from '../../form';

export const metadata: Metadata = { title: 'Two-factor sign-in' };
export const dynamic = 'force-dynamic';

export default async function VerifyPage() {
  if (await currentUser()) redirect('/dashboard');
  if (!(await pendingTwoFactorUser())) redirect('/login');

  return (
    <div className="card p-7">
      <h1 className="text-xl font-semibold text-white">Enter your code</h1>
      <p className="mt-1.5 text-sm text-ink-300">
        Open your authenticator app and type the 6-digit code for MethodePay. Lost your phone? Use
        one of your recovery codes instead.
      </p>

      <AuthForm action={verifyTwoFactorAction} submitLabel="Verify and sign in">
        <div>
          <label className="label" htmlFor="code">
            Code
          </label>
          <input
            id="code"
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode="text"
            maxLength={40}
            className="input font-mono tracking-widest"
            placeholder="123 456"
          />
        </div>
      </AuthForm>

      <p className="mt-6 text-center text-sm text-ink-400">
        <Link href="/login" className="hover:text-white">
          Use a different account
        </Link>
      </p>
    </div>
  );
}
