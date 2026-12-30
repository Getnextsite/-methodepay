'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { createSession, destroySession, hashPassword, verifyPassword } from '@/lib/auth';
import { provisionAccountDefaults } from '@/lib/gateway/context';
import { createPlanCheckout } from '@/lib/billing';
import { openFirstLink } from '@/lib/first-link';
import { strictAddressProblem } from '@/lib/orbit/address';
import { DRAFT_PHOTO_MAX, readLinkDraft } from '@/lib/link-draft';
import { readPlanChoice } from './signup/plan-choice';
import { setActiveAccount } from '@/lib/tenancy';
import { TOO_MANY, forgetAttempts, tooMany, visitorIp } from '@/lib/throttle';
import { checkSecondFactor, clearPendingTwoFactor, pendingTwoFactorUser, startPendingTwoFactor } from '@/lib/two-factor';

export type FormState = { error?: string; message?: string; ok?: boolean } | undefined;

const signUpSchema = z.object({
  name: z.string().trim().min(1, 'Tell us your name.').max(120),
  storeName: z.string().trim().min(1, 'Your store needs a name.').max(120),
  email: z.string().trim().toLowerCase().email('That does not look like an email address.'),
  // Length beats complexity rules: a long passphrase survives a leak better
  // than "P@ssw0rd!" and people actually remember it.
  password: z.string().min(10, 'Use at least 10 characters.').max(200),
});

export async function signUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signUpSchema.safeParse({
    name: formData.get('name'),
    storeName: formData.get('storeName'),
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' };
  }
  const { name, storeName, email, password } = parsed.data;
  // Checked before the store exists, so a mistyped address is fixed here.
  const linkField = formData.get('link');
  const link = typeof linkField === 'string' && linkField ? readLinkDraft(linkField.slice(0, DRAFT_PHOTO_MAX)) : null;
  if (link?.error) return { error: link.error };
  const payout = link?.draft?.payout;
  const wrong = payout ? strictAddressProblem(payout.coin, payout.network, payout.address) : null;
  if (wrong) return { error: `Your ${payout!.label} address: ${wrong}` };
  if (await tooMany('signup', await visitorIp(), 10, 60)) return { error: TOO_MANY };

  const emailTaken = async () => Boolean(await prisma.user.findUnique({ where: { email }, select: { id: true } }));
  const TAKEN = { error: 'An account already exists for that email. Try signing in instead.' };
  if (await emailTaken()) return TAKEN;

  const passwordHash = await hashPassword(password);
  const create = async () => prisma.user.create({
    data: {
      email,
      name,
      passwordHash,
      memberships: {
        create: {
          role: 'OWNER',
          account: {
            create: {
              name: storeName,
              slug: await uniqueSlug(storeName),
              planTier: 'FREE',
              // No trial clock: the store is built and previewed for free, and
              // takes payments once it has a plan.
            },
          },
        },
      },
    },
    include: { memberships: true },
  });
  // Someone else can take the same store address, or the same form can arrive
  // twice, between the check and the save: look again instead of failing.
  let user: Awaited<ReturnType<typeof create>> | null = null;
  for (let attempt = 1; !user; attempt += 1) {
    try {
      user = await create();
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002' || attempt === 5) throw error;
      if (await emailTaken()) return TAKEN;
    }
  }

  const accountId = user.memberships[0].accountId;
  await provisionAccountDefaults(accountId, storeName);
  await createSession(user.id);
  await setActiveAccount(accountId);

  let linkId: string | null = null;
  if (link?.draft) {
    linkId = await openFirstLink({ accountId, email }, link.draft).catch((error) => {
      // The store exists by now; setup asks for the same details.
      console.error('[signup] first link', error);
      return null;
    });
  }

  // Picked on the pricing page: straight to paying for it.
  const plan = readPlanChoice(formData.get('plan'), formData.get('interval'));
  if (plan) {
    const checkout = await createPlanCheckout(accountId, plan.tier, plan.interval).catch((error) => {
      console.error('[signup] plan checkout', error);
      return { url: undefined };
    });
    redirect(checkout.url ?? '/dashboard/billing');
  }
  if (linkId) redirect(`/dashboard/links/${linkId}?created=1`);

  // Straight into setup rather than the dashboard. A store with no rail
  // configured cannot take a penny, and every dashboard screen at that point
  // is an empty state asking the merchant to go and find something else.
  redirect('/onboarding/setup/store');
}

/** Compared against when the email is unknown, at the strength of a real hash. The answer is thrown away. */
const NOBODY = '$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';

const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter your email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' };
  }

  const { email } = parsed.data;
  const ip = await visitorIp();
  // Per person and place first, so a stranger cannot lock the owner out. The
  // wide limit per email only stops guessing spread over many addresses.
  const limits = [tooMany('login', `${email}|${ip ?? ''}`, 10, 15), tooMany('login-ip', ip, 50, 15), tooMany('login-email', email, 200, 60)];
  if ((await Promise.all(limits)).some(Boolean)) return { error: TOO_MANY };

  const user = await prisma.user.findUnique({ where: { email } });
  // One message for both a missing user and a wrong password: anything else
  // turns the login form into an account-enumeration oracle.
  const generic = { error: 'Those details do not match an account.' };
  // An unknown email takes as long as a wrong password, so timing tells nothing either.
  const matches = await verifyPassword(parsed.data.password, user?.passwordHash ?? NOBODY);
  if (!user || !matches) return generic;
  await forgetAttempts('login', `${email}|${ip ?? ''}`);

  // With 2FA on, a correct password earns only a five-minute pending step.
  if (user.totpEnabledAt) {
    await startPendingTwoFactor(user.id);
    redirect('/login/verify');
  }

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user.id);
  redirect('/dashboard');
}

export async function verifyTwoFactorAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const userId = await pendingTwoFactorUser();
  if (!userId) return { error: 'That sign-in expired. Start again from the sign-in page.' };

  const code = String(formData.get('code') ?? '').trim().slice(0, 40);
  if (!code) return { error: 'Enter the code from your authenticator app.' };

  const result = await checkSecondFactor(userId, code);
  if (!result.ok) return { error: result.error };

  await clearPendingTwoFactor();
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  await createSession(userId);
  redirect('/dashboard');
}

export async function signOutAction(): Promise<void> {
  await destroySession();
  redirect('/login');
}

async function uniqueSlug(name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'store';

  let candidate = base;
  let n = 2;
  // Slugs are public (they appear in checkout URLs), so collisions have to be
  // resolved rather than merged.
  while (await prisma.account.findUnique({ where: { slug: candidate }, select: { id: true } })) {
    candidate = `${base}-${n}`;
    n += 1;
  }
  return candidate;
}
