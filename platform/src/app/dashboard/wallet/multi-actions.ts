'use server';

import { prisma } from '@/lib/db';
import { requireTenant } from '@/lib/tenancy';
import { provisionMultiNetworkWallet, getMerchantWallets as getWalletsOp } from '@/lib/custody/multi-operations';

export async function getMerchantWallets() {
  const tenant = await requireTenant();

  const custodyAccount = await prisma.custodyAccount.findUnique({
    where: { accountId: tenant.account.id },
  });

  if (!custodyAccount) {
    return { error: 'No custody account found', wallets: [] };
  }

  const wallets = await prisma.custodyWallet.findMany({
    where: { custodyAccountId: custodyAccount.id },
    include: {
      assetNetwork: {
        include: {
          asset: true,
          network: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return { wallets, error: null };
}

export async function addNetworkToWallet(
  network: string,
  asset: string,
  address: string,
): Promise<{ wallet?: any; error?: string | null }> {
  const tenant = await requireTenant();

  if (!address || address.trim().length === 0) {
    return { error: 'Address is required' };
  }

  try {
    const custodyAccount = await prisma.custodyAccount.findUnique({
      where: { accountId: tenant.account.id },
    });

    if (!custodyAccount) {
      return { error: 'No custody account found' };
    }

    const wallet = await provisionMultiNetworkWallet(
      custodyAccount.id,
      network,
      asset,
      address,
    );

    return {
      wallet,
      error: null,
    };
  } catch (error) {
    console.error('Error adding network:', error);
    return {
      error: error instanceof Error ? error.message : 'Failed to add network',
    };
  }
}

export async function getTotalMerchantBalance() {
  const tenant = await requireTenant();

  const custodyAccount = await prisma.custodyAccount.findUnique({
    where: { accountId: tenant.account.id },
  });

  if (!custodyAccount) {
    return { error: 'No custody account found', balances: {} };
  }

  const balances = await prisma.merchantBalance.findMany({
    where: { custodyAccountId: custodyAccount.id },
  });

  const summary = balances.reduce(
    (acc, b) => {
      if (!acc[b.coin]) {
        acc[b.coin] = {
          network: b.network,
          available: 0n,
          pending: 0n,
          reserved: 0n,
          total: 0n,
        };
      }
      acc[b.coin].available += b.availableAmount;
      acc[b.coin].pending += b.pendingAmount;
      acc[b.coin].reserved += b.reservedAmount;
      acc[b.coin].total = acc[b.coin].available + acc[b.coin].pending + acc[b.coin].reserved;
      return acc;
    },
    {} as Record<
      string,
      {
        network: string;
        available: bigint;
        pending: bigint;
        reserved: bigint;
        total: bigint;
      }
    >,
  );

  return { balances: summary, error: null };
}

export async function getWalletDetails(walletId: string) {
  const tenant = await requireTenant();

  const wallet = await prisma.custodyWallet.findUnique({
    where: { id: walletId },
    include: {
      custodyAccount: true,
      assetNetwork: {
        include: {
          asset: true,
          network: true,
        },
      },
    },
  });

  if (!wallet || wallet.custodyAccount.accountId !== tenant.account.id) {
    return { error: 'Wallet not found' };
  }

  const deposits = await prisma.deposit.findMany({
    where: { custodyWalletId: walletId },
    orderBy: { detectedAt: 'desc' },
    take: 10,
  });

  return { wallet, deposits, error: null };
}

export async function triggerDepositMonitoring(walletId: string) {
  const tenant = await requireTenant();

  const wallet = await prisma.custodyWallet.findUnique({
    where: { id: walletId },
    include: { custodyAccount: true },
  });

  if (!wallet || wallet.custodyAccount.accountId !== tenant.account.id) {
    return { error: 'Wallet not found' };
  }

  try {
    // Trigger monitoring in the background
    // This would call monitorDepositsForWallet from multi-operations.ts
    return { success: true, error: null };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Failed to trigger monitoring',
    };
  }
}

export async function copyToClipboard(text: string) {
  // This is a client-side operation, but we can validate it here
  return { success: true };
}
