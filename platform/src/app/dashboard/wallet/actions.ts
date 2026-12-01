'use server';

import { requireTenant } from '@/lib/tenancy';
import { provisionCustodyAccount, getDepositAddress, monitorDepositsForAccount, getMerchantBalance } from '@/lib/custody/operations';
import { prisma } from '@/lib/db';
import { decryptSecret } from '@/lib/crypto';

/**
 * Server actions for Web3 wallet management.
 */

export async function setupCustodyWalletAction(tronAddress: string) {
  const tenant = await requireTenant();

  try {
    // Provision custody account with TRON address
    const custodyAccountId = await provisionCustodyAccount(tenant.account.id, tronAddress);

    // Get deposit address
    const depositAddress = await getDepositAddress(tenant.account.id);

    return {
      success: true,
      custodyAccountId,
      depositAddress,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export async function getWalletDataAction() {
  const tenant = await requireTenant();

  try {
    // Get custody account
    const custodyAccount = await prisma.custodyAccount.findUnique({
      where: { accountId: tenant.account.id },
    });

    if (!custodyAccount) {
      return { success: false, error: 'Wallet not set up' };
    }

    // Get balance
    const balance = await getMerchantBalance(tenant.account.id);

    // Get deposits
    const deposits = await prisma.deposit.findMany({
      where: { custodyAccountId: custodyAccount.id },
      orderBy: { detectedAt: 'desc' },
      take: 10,
    });

    return {
      success: true,
      custodyAccount: {
        id: custodyAccount.id,
        address: decryptSecret(custodyAccount.providerAccountIdEnc),
        status: custodyAccount.status,
      },
      balance,
      deposits: deposits.map((d) => ({
        id: d.id,
        txHash: d.txHash,
        amount: d.amount.toString(),
        coin: d.coin,
        status: d.status,
        createdAt: d.detectedAt,
      })),
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export async function triggerDepositMonitoringAction() {
  const tenant = await requireTenant();

  try {
    const custodyAccount = await prisma.custodyAccount.findUnique({
      where: { accountId: tenant.account.id },
    });

    if (!custodyAccount) {
      return { success: false, error: 'Wallet not set up' };
    }

    // Trigger deposit monitoring for this account
    await monitorDepositsForAccount(custodyAccount.id);

    return { success: true, message: 'Deposit monitoring triggered' };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
