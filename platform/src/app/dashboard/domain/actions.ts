'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { addDomain, checkDomain, removeDomain } from '@/lib/domains/service';
import type { DnsRecord } from '@/lib/domains/hosting';
import { entitlementsFor } from '@/lib/entitlements';
import { ForbiddenError, assertRole, requireTenant } from '@/lib/tenancy';
import { TOO_MANY, tooMany } from '@/lib/throttle';

export type DomainState = { error?: string; message?: string; records?: DnsRecord[] } | undefined;

async function admin() {
  const tenant = await requireTenant();
  assertRole(tenant, 'ADMIN');
  return tenant;
}

async function guarded(run: () => Promise<DomainState>): Promise<DomainState> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: error.message };
    throw error;
  }
}

export async function addDomainAction(_prev: DomainState, formData: FormData): Promise<DomainState> {
  return guarded(async () => {
    const { account, user } = await admin();
    if (!entitlementsFor(account).customDomain) return { error: 'Your own checkout address is part of the Agency plan.' };
    if (await tooMany('domain', account.id, 20, 60)) return { error: TOO_MANY };
    const result = await addDomain(account.id, String(formData.get('hostname') ?? ''), user.email);
    if (result.error !== undefined) return { error: result.error, records: result.record ? [result.record] : undefined };
    revalidatePath('/dashboard/domain');
    return undefined;
  });
}

export async function checkDomainAction(_prev: DomainState, _formData: FormData): Promise<DomainState> {
  return guarded(async () => {
    const { account } = await admin();
    if (!entitlementsFor(account).customDomain) return { error: 'Your own checkout address is part of the Agency plan.' };
    if (await tooMany('domain-check', account.id, 30, 15)) return { error: TOO_MANY };
    const row = await prisma.domain.findFirst({ where: { accountId: account.id } });
    if (!row) return { error: 'Add an address first.' };
    const check = await checkDomain(row);
    revalidatePath('/dashboard/domain');
    switch (check.state) {
      case 'live':
        return { message: 'It works. Your links and emails to buyers use this address.' };
      case 'proof':
        return { error: 'We cannot see the TXT record yet. New records usually take a few minutes, sometimes a few hours. Check the name and value are exactly as shown.' };
      case 'records':
        return { error: 'This domain is also known to our host from somewhere else, so it asks for one more record:', records: check.records };
      case 'hosting':
        return { error: check.error };
      case 'waiting':
        return {
          message: check.manual
            ? 'The domain is yours, that part is done. MethodePay still has to switch this address on. We check every day and email you when it works.'
            : 'The domain is yours, that part is done. Now we are waiting for the CNAME record and the security certificate, usually a few minutes. If it takes longer than an hour, check the CNAME record.',
        };
      case 'unsure':
        return { error: 'We could not check just now. Nothing was changed. Try again in a few minutes.' };
    }
  });
}

export async function removeDomainAction(_prev: DomainState, _formData: FormData): Promise<DomainState> {
  return guarded(async () => {
    const { account, user } = await admin();
    const host = await removeDomain(account.id, user.email);
    revalidatePath('/dashboard/domain');
    return host ? { message: `${host} was removed. You can delete its DNS records now.` } : { error: 'There was nothing to remove.' };
  });
}
