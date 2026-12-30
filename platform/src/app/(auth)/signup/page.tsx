import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { signUpAction } from '../actions';
import { AuthForm } from '../form';
import { LinkDraftNotice } from './link-draft';
import { PlanSummary, readPlanChoice } from './plan-choice';

export const metadata: Metadata = { title: 'Create your store' };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ from?: string; plan?: string; interval?: string }> }) {
  const query = await searchParams;
  const plan = readPlanChoice(query.plan, query.interval);
  // the browser carries the #link part over, so the form there can fill itself in
  if (await currentUser()) redirect(query.from === 'link' ? '/dashboard/links/new' : plan ? '/dashboard/billing' : '/dashboard');

  return (
    <div className="card p-7">
      <h1 className="text-xl font-semibold text-white">Create your store</h1>
      <p className="mt-1.5 text-sm text-ink-300">
        {plan
          ? 'Then pay for your plan. Your checkout takes payments as soon as that payment is confirmed.'
          : 'Build your store and preview your checkout for free. Choose a plan when you want to take payments.'}
      </p>

      <AuthForm action={signUpAction} submitLabel={plan ? 'Continue to payment' : 'Create my store'}>
        {plan ? <PlanSummary {...plan} /> : null}
        <LinkDraftNotice />
        <div>
          <label className="label" htmlFor="storeName">
            Store name
          </label>
          <input
            id="storeName"
            name="storeName"
            required
            maxLength={120}
            className="input"
            placeholder="Atlas Digital"
          />
          <p className="mt-1.5 text-xs text-ink-400">
            Buyers see this on your checkout and in their receipts.
          </p>
        </div>
        <div>
          <label className="label" htmlFor="name">
            Your name
          </label>
          <input id="name" name="name" required maxLength={120} autoComplete="name" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            className="input"
            placeholder="you@example.com"
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            required
            className="input"
          />
          <p className="mt-1.5 text-xs text-ink-400">At least 10 characters.</p>
        </div>
      </AuthForm>

      <p className="mt-6 text-sm text-ink-300">
        Already have a store?{' '}
        <Link href="/login" className="font-medium text-mint hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
