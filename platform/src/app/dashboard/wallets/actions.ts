'use server';

import { revalidatePath } from 'next/cache';
import { requireTenant, assertRole, ForbiddenError, type Tenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { parseChainVerify } from '@/lib/chain/settings';
import { coinInfo } from '@/lib/crypto-catalog';
import { dismissPayment } from '@/lib/orbit/engine';
import {
  AddressError,
  addAddresses,
  editAddress,
  makeAddressFirst,
  preferNetwork,
  removeAddress,
  setAddressShown,
} from '@/lib/orbit/addresses';
import type { ActionState } from '@/components/action-form';

async function run(work: (tenant: Tenant) => Promise<ActionState>): Promise<ActionState> {
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');
    const result = await work(tenant);
    revalidatePath('/dashboard/wallets');
    return result;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof AddressError) return { error: error.message };
    throw error;
  }
}

export async function dismissPaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const done = await dismissPayment(tenant.account.id, String(formData.get('kind') ?? ''), idOf(formData));
    return done ? { message: 'Removed from this list.' } : { error: 'That payment is no longer in the list.' };
  });
}

const actorOf = (tenant: Tenant) => ({ accountId: tenant.account.id, email: tenant.user.email });
const idOf = (formData: FormData) => String(formData.get('id') ?? '');

/**
 * Save one coin on several networks in one go. The form sends one
 * `address:<network>` field per network; blank ones are skipped. If any
 * address is wrong nothing is saved, so a half-saved coin never happens.
 */
export async function addWalletsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const custom = formData.get('coin') === '__other';
    const coin = (custom ? String(formData.get('customCoin') ?? '') : String(formData.get('coin') ?? ''))
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9.]/g, '')
      .slice(0, 16);
    if (!coin) return { error: 'Pick a coin.' };

    const entries: { network: string; address: string }[] = [];
    if (custom) {
      const network = String(formData.get('customNetwork') ?? '').trim().slice(0, 32);
      const address = String(formData.get('customAddress') ?? '').trim().slice(0, 190);
      if (!network) return { error: 'Name the network, for example "Avalanche C-Chain".' };
      if (address) entries.push({ network, address });
    } else {
      const info = coinInfo(coin);
      if (!info) return { error: 'Unknown coin.' };
      for (const net of info.networks) {
        const address = String(formData.get(`address:${net.id}`) ?? '').trim().slice(0, 190);
        if (address) entries.push({ network: net.id, address });
      }
    }
    if (entries.length === 0) return { error: 'Paste at least one receive address.' };

    const label = String(formData.get('label') ?? '').trim().slice(0, 60);
    const { added, standby } = await addAddresses(actorOf(tenant), coin, entries, label);
    if (!added) return { message: 'You had already saved that. Nothing changed.' };
    const standbyNote = standby
      ? ' Buyers still see the address you had first; the new one is on standby until you choose “Use this one”.'
      : '';
    return { message: `${coin} saved on ${added} network${added === 1 ? '' : 's'}.${standbyNote}` };
  });
}

export async function updateAddressAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const qrImageUrl = String(formData.get('qrImageUrl') ?? '').trim() || null;
    if (qrImageUrl && !/^https:\/\//.test(qrImageUrl)) return { error: 'The QR image must be an https link.' };
    await editAddress(actorOf(tenant), idOf(formData), {
      address: String(formData.get('address') ?? '').trim().slice(0, 190),
      label: String(formData.get('label') ?? '').trim().slice(0, 60),
      qrImageUrl,
    });
    return { message: 'Saved.' };
  });
}

export async function toggleWalletAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const shown = formData.get('shown') === 'yes';
    await setAddressShown(actorOf(tenant), idOf(formData), shown);
    return { message: shown ? 'Shown to buyers again.' : 'Hidden from buyers. It stays saved here.' };
  });
}

export async function removeWalletAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    await removeAddress(actorOf(tenant), idOf(formData));
    return { message: 'Address removed. Payments for orders already placed with it are still recognised.' };
  });
}

export async function makeFirstAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    await makeAddressFirst(actorOf(tenant), idOf(formData));
    return { message: 'Buyers now see this address.' };
  });
}

export async function preferNetworkAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    await preferNetwork(actorOf(tenant), String(formData.get('coin') ?? ''), String(formData.get('network') ?? ''));
    return { message: 'This network is now offered first.' };
  });
}

/** Move a whole coin up or down in the order buyers see. */
export async function moveCoinAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const coin = String(formData.get('coin') ?? '');
    const direction = formData.get('direction') === 'up' ? -1 : 1;
    const wallets = await prisma.wallet.findMany({
      where: { accountId: tenant.account.id, retiredAt: null },
      orderBy: [{ sortOrder: 'asc' }, { coin: 'asc' }],
      select: { coin: true },
    });
    const order = [...new Set(wallets.map((w) => w.coin))];
    const i = order.indexOf(coin);
    const j = i + direction;
    if (i < 0 || j < 0 || j >= order.length) return { message: 'Already there.' };
    [order[i], order[j]] = [order[j], order[i]];
    await prisma.$transaction(
      order.map((c, index) =>
        prisma.wallet.updateMany({ where: { accountId: tenant.account.id, coin: c }, data: { sortOrder: (index + 1) * 10 } }),
      ),
    );
    return { message: `${coin} moved ${direction < 0 ? 'up' : 'down'}.` };
  });
}

export async function saveVerifyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(async (tenant) => {
    const chainVerify = parseChainVerify({
      enabled: formData.get('enabled') === 'on',
      mode: formData.get('mode') === 'review' ? 'review' : 'auto',
      watch: formData.get('watch') === 'on',
    });
    await prisma.notificationSettings.upsert({
      where: { accountId: tenant.account.id },
      create: { accountId: tenant.account.id, chainVerify },
      update: { chainVerify },
    });
    return { message: 'Verification settings saved.' };
  });
}
