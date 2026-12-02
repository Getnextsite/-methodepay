'use server';

import { revalidatePath } from 'next/cache';
import { Interface, JsonRpcProvider, getAddress, type TransactionResponse } from 'ethers';
import { requireTenant, assertRole, ForbiddenError } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { ERC20_ABI, findNetwork, type EvmNetwork } from '@/lib/evm-wallet/networks';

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

const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const erc20 = new Interface(ERC20_ABI);

function rpc(net: EvmNetwork) {
  return new JsonRpcProvider(net.rpcUrl, net.chainId, { staticNetwork: true });
}

async function activeWallet(accountId: string) {
  return prisma.web3Wallet.findFirst({
    where: { accountId, status: 'active' },
    select: { id: true, address: true },
  });
}

/**
 * Records a send the browser just broadcast. Every field is read back from the
 * chain, so the browser can only point at a transaction, not describe one.
 */
export async function recordSendAction(networkId: string, txHash: string): Promise<Result> {
  try {
    const tenant = await requireTenant();
    assertRole(tenant, 'ADMIN');
    const net = findNetwork(networkId);
    if (!net || !HASH_RE.test(txHash)) return { ok: false, error: 'Unknown network or hash.' };
    const wallet = await activeWallet(tenant.account.id);
    if (!wallet) return { ok: false, error: 'No wallet.' };

    const provider = rpc(net);
    let tx: TransactionResponse | null = null;
    for (let i = 0; i < 5 && !tx; i++) {
      tx = await provider.getTransaction(txHash);
      if (!tx) await new Promise((r) => setTimeout(r, 1500));
    }
    if (!tx) return { ok: false, error: 'Transaction not found on the network yet.' };
    if (getAddress(tx.from) !== wallet.address || Number(tx.chainId) !== net.chainId) {
      return { ok: false, error: 'That transaction is not from this wallet.' };
    }

    let asset = net.symbol;
    let to = tx.to ? getAddress(tx.to) : '';
    let amount = tx.value;
    const token = net.tokens.find((t) => tx.to && getAddress(t.address) === getAddress(tx.to));
    if (token) {
      const parsed = erc20.parseTransaction({ data: tx.data });
      if (parsed?.name !== 'transfer') return { ok: false, error: 'Unsupported token call.' };
      asset = token.symbol;
      to = getAddress(parsed.args[0] as string);
      amount = parsed.args[1] as bigint;
    }

    await prisma.web3Transaction.upsert({
      where: { txHash: tx.hash },
      update: {},
      create: {
        walletId: wallet.id,
        txType: 'send',
        network: net.id,
        txHash: tx.hash,
        fromAddress: wallet.address,
        toAddress: to,
        fromAsset: asset,
        toAsset: asset,
        fromAmount: amount,
        toAmount: amount,
        gasFeePaid: 0n,
        gasAsset: net.symbol,
        status: 'pending',
      },
    });
    revalidatePath('/dashboard/wallet');
    return { ok: true };
  } catch (error) {
    if (error instanceof ForbiddenError) return { ok: false, error: error.message };
    throw error;
  }
}

/** Settles pending sends from their on-chain receipts. */
export async function refreshPendingAction(): Promise<{ updated: number }> {
  const tenant = await requireTenant();
  const wallet = await activeWallet(tenant.account.id);
  if (!wallet) return { updated: 0 };
  const pending = await prisma.web3Transaction.findMany({
    where: { walletId: wallet.id, status: 'pending' },
    take: 20,
  });
  let updated = 0;
  for (const row of pending) {
    const net = findNetwork(row.network);
    if (!net) continue;
    try {
      const receipt = await rpc(net).getTransactionReceipt(row.txHash);
      if (!receipt) continue;
      await prisma.web3Transaction.update({
        where: { id: row.id },
        data: {
          status: receipt.status === 1 ? 'confirmed' : 'failed',
          confirmations: 1,
          confirmedAt: new Date(),
          gasFeePaid: receipt.fee,
          failureReason: receipt.status === 1 ? null : 'Reverted on-chain',
        },
      });
      updated++;
    } catch {
      // Network hiccup: leave it pending and try again on the next refresh.
    }
  }
  if (updated) revalidatePath('/dashboard/wallet');
  return { updated };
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
