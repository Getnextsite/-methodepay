'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { SESSION_COOKIE, hashPassword, requireUser, verifyPassword } from '@/lib/auth';
import { decryptSecret, encryptSecret, sha256 } from '@/lib/crypto';
import { checkSecondFactor } from '@/lib/two-factor';
import { generateRecoveryCodes, generateTotpSecret, normalizeRecoveryCode, verifyTotp } from '@/lib/totp';
import type { ActionState } from '@/components/action-form';

export type CodesState = { error?: string; codes?: string[] } | undefined;

async function currentTokenHash(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? sha256(token) : null;
}

async function freshUser() {
  const me = await requireUser();
  const user = await prisma.user.findUnique({ where: { id: me.id } });
  if (!user) throw new Error('User vanished');
  return user;
}

const passwordSchema = z
  .object({
    current: z.string().min(1, 'Enter your current password.'),
    next: z.string().min(10, 'Use at least 10 characters.').max(200),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, { message: 'The new passwords do not match.' });

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = passwordSchema.safeParse({
    current: formData.get('current'),
    next: formData.get('next'),
    confirm: formData.get('confirm'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the form.' };
  const user = await freshUser();
  if (!(await verifyPassword(parsed.data.current, user.passwordHash))) return { error: 'Your current password is not right.' };

  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(parsed.data.next) } });
  // Anyone signed in elsewhere with the old password is signed out.
  const keep = await currentTokenHash();
  const { count } = await prisma.session.deleteMany({ where: { userId: user.id, ...(keep ? { NOT: { tokenHash: keep } } : {}) } });
  revalidatePath('/dashboard/security');
  return { message: count ? `Password changed. ${count} other session${count === 1 ? ' was' : 's were'} signed out.` : 'Password changed.' };
}

export async function startTwoFactorSetupAction(): Promise<void> {
  const user = await freshUser();
  if (user.totpEnabledAt) return;
  await prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: encryptSecret(generateTotpSecret()) } });
  revalidatePath('/dashboard/security');
}

export async function cancelTwoFactorSetupAction(): Promise<void> {
  const user = await freshUser();
  if (user.totpEnabledAt) return;
  await prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: null } });
  revalidatePath('/dashboard/security');
}

async function issueRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: userId },
    data: { totpRecoveryHashes: codes.map((c) => sha256(normalizeRecoveryCode(c))) },
  });
  return codes;
}

export async function confirmTwoFactorAction(_prev: CodesState, formData: FormData): Promise<CodesState> {
  const user = await freshUser();
  if (user.totpEnabledAt) return { error: 'Two-factor sign-in is already on.' };
  const secret = decryptSecret(user.totpSecretEnc);
  if (!secret) return { error: 'Start the setup again.' };
  if (!verifyTotp(secret, String(formData.get('code') ?? ''))) {
    return { error: 'That code is not right. Make sure your phone’s clock is set automatically, then try the newest code.' };
  }
  await prisma.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpFailures: 0, totpLockedUntil: null } });
  const codes = await issueRecoveryCodes(user.id);
  // No revalidate here: the page re-renders on the next visit, after the codes are saved.
  return { codes };
}

export async function regenerateRecoveryCodesAction(_prev: CodesState, formData: FormData): Promise<CodesState> {
  const user = await freshUser();
  if (!user.totpEnabledAt) return { error: 'Turn on two-factor sign-in first.' };
  const check = await checkSecondFactor(user.id, String(formData.get('code') ?? ''));
  if (!check.ok) return { error: check.error };
  return { codes: await issueRecoveryCodes(user.id) };
}

export async function disableTwoFactorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await freshUser();
  if (!user.totpEnabledAt) return { error: 'Two-factor sign-in is already off.' };
  if (!(await verifyPassword(String(formData.get('password') ?? ''), user.passwordHash))) return { error: 'Your password is not right.' };
  const check = await checkSecondFactor(user.id, String(formData.get('code') ?? ''));
  if (!check.ok) return { error: check.error };
  await prisma.user.update({
    where: { id: user.id },
    data: { totpSecretEnc: null, totpEnabledAt: null, totpRecoveryHashes: [], totpFailures: 0, totpLockedUntil: null },
  });
  revalidatePath('/dashboard/security');
  return { message: 'Two-factor sign-in is off.' };
}

export async function revokeSessionAction(formData: FormData): Promise<void> {
  const user = await freshUser();
  const id = String(formData.get('id') ?? '');
  const keep = await currentTokenHash();
  await prisma.session.deleteMany({ where: { id, userId: user.id, ...(keep ? { NOT: { tokenHash: keep } } : {}) } });
  revalidatePath('/dashboard/security');
}

export async function revokeOtherSessionsAction(): Promise<void> {
  const user = await freshUser();
  const keep = await currentTokenHash();
  await prisma.session.deleteMany({ where: { userId: user.id, ...(keep ? { NOT: { tokenHash: keep } } : {}) } });
  revalidatePath('/dashboard/security');
}
