import Link from 'next/link';
import type { Metadata } from 'next';
import { emailConfigured } from '@/lib/env';
import { forgotPasswordAction } from '../reset-actions';
import { AuthForm } from '../form';

export const metadata: Metadata = { title: 'Forgot your password' };
export const dynamic = 'force-dynamic';

export default function ForgotPage() {
  return (
    <div className="card p-7">
      <h1 className="text-xl font-semibold text-white">Forgot your password?</h1>
      {emailConfigured() ? (
        <>
          <p className="mt-1.5 text-sm text-ink-300">Enter the email you sign in with. We will send you a link to choose a new password.</p>
          <AuthForm action={forgotPasswordAction} submitLabel="Email me a link">
            <div>
              <label className="label" htmlFor="email">
                Email
              </label>
              <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} className="input" placeholder="you@example.com" />
            </div>
          </AuthForm>
        </>
      ) : (
        <p className="mt-1.5 text-sm leading-relaxed text-ink-300">
          Reset links are sent by email, and email is not switched on here yet. Please try again later.
        </p>
      )}
      <p className="mt-6 text-sm text-ink-300">
        <Link href="/login" className="font-medium text-mint hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
