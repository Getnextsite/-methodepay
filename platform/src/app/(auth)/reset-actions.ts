'use server';

import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { createSession, destroySession } from '@/lib/auth';
import { emailConfigured } from '@/lib/env';
import { readResetToken, sendPasswordChanged, sendResetLink, applyPasswordReset } from '@/lib/password-reset';
import { TOO_MANY, forgetAttempts, tooMany, visitorIp } from '@/lib/throttle';
import { startPendingTwoFactor } from '@/lib/two-factor';
import type { FormState } from './actions';

const LINK_DEAD = 'This link has expired or was already used. Ask for a new one.';

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z.string().trim().toLowerCase().max(254).email().safeParse(formData.get('email'));
  if (!parsed.success) return { error: 'Enter your email address.' };
  if (!emailConfigured()) return { error: 'We cannot send emails at the moment, so no link was sent.' };

  const email = parsed.data;
  const ip = await visitorIp();
  const limits = [tooMany('reset', `${email}|${ip ?? ''}`, 4, 60), tooMany('reset-ip', ip, 20, 60), tooMany('reset-email', email, 12, 60)];
  if ((await Promise.all(limits)).some(Boolean)) return { error: TOO_MANY };

  after(() => sendResetLink(email));
  // The same reply, just as fast, whether or not the email has an account.
  return { message: `If ${email} has an account, a link is on its way. It works for 30 minutes. Check your spam folder too.` };
}

const newPassword = z
  .object({ password: z.string().min(10, 'Use at least 10 characters.').max(200), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: 'The two passwords do not match.' });

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await readResetToken(String(formData.get('token') ?? ''));
  if (!user) return { error: LINK_DEAD };
  const parsed = newPassword.safeParse({ password: formData.get('password'), confirm: formData.get('confirm') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' };

  if (!(await applyPasswordReset(user, parsed.data.password))) return { error: LINK_DEAD };
  await forgetAttempts('login', `${user.email}|${(await visitorIp()) ?? ''}`);
  after(() => sendPasswordChanged(user.email));

  // Whoever was signed in on this browser is not any more.
  await destroySession();
  // The link replaces the password, never the second step.
  if (user.totpEnabledAt) {
    await startPendingTwoFactor(user.id);
    redirect('/login/verify');
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user.id);
  redirect('/dashboard');
}
