'use server';

import { revalidatePath } from 'next/cache';
import { getAddress } from 'ethers';
import { requireTenant, assertRole, ForbiddenError } from '@/lib/tenancy';
import { prisma } from '@/lib/db';

type Result = { ok: true } | { ok: false; error: string };

const MAX_KEYSTORE_BYTES = 16_000;

/**
 * Stores the merchant's wallet: its public address and the keystore the
 * browser encrypted with the merchant's password. The password and the
 * plaintext key never reach the server, so this backup cannot be opened here.
 */
export async function saveWalletAction(address: string, keystore: string): Promise<Result> {
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');

    let checksummed: string;
    try {
      checksummed = getAddress(address);
    } catch {
      return { ok: false, error: 'That is not a valid address.' };
    }
    if (keystore.length > MAX_KEYSTORE_BYTES) return { ok: false, error: 'Keystore is too large.' };

    let parsed: { address?: unknown; crypto?: unknown; Crypto?: unknown };
    try {
      parsed = JSON.parse(keystore);
    } catch {
      return { ok: false, error: 'Keystore is not valid JSON.' };
    }
    if (!(parsed.crypto || parsed.Crypto) || typeof parsed.address !== 'string') {
      return { ok: false, error: 'Keystore is not an encrypted Ethereum keystore.' };
    }
    if (getAddress(`0x${parsed.address.replace(/^0x/i, '')}`) !== checksummed) {
      return { ok: false, error: 'Keystore does not match the address.' };
    }

    const existing = await prisma.web3Wallet.findFirst({
      where: { accountId: tenant.account.id, status: 'active' },
      select: { id: true },
    });
    if (existing) return { ok: false, error: 'This store already has a wallet. Remove it first.' };

    await prisma.web3Wallet.create({
      data: {
        accountId: tenant.account.id,
        name: 'Main wallet',
        address: checksummed,
        // Holds the password-encrypted keystore (scrypt + AES), not a server-encrypted key.
        privateKeyEnc: keystore,
        mnemonicEnc: '',
        status: 'active',
      },
    });
    revalidatePath('/dashboard/wallet');
    return { ok: true };
  } catch (error) {
    if (error instanceof ForbiddenError) return { ok: false, error: error.message };
    throw error;
  }
}

/** Archives the wallet record. Funds stay on-chain under the merchant's key. */
export async function removeWalletAction(): Promise<Result> {
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'OWNER');
    await prisma.web3Wallet.updateMany({
      where: { accountId: tenant.account.id, status: 'active' },
      data: { status: 'archived' },
    });
    revalidatePath('/dashboard/wallet');
    return { ok: true };
  } catch (error) {
    if (error instanceof ForbiddenError) return { ok: false, error: error.message };
    throw error;
  }
}
