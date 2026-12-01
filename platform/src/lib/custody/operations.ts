import { assertWalletEnabled } from '@/lib/wallet-disabled';
import 'server-only';
import { prisma } from '../db';
import { getProvider } from './index';
import { encryptSecret, decryptSecret } from '../crypto';

/**
 * High-level custody operations for the MethodePay application.
 *
 * These functions:
 * - Use the custody provider adapter
 * - Manage database state (CustodyAccount, Deposit, Withdrawal, etc.)
 * - Coordinate between blockchain and ledger
 * - Handle error cases and idempotency
 */

/**
 * Provision a custody account for a merchant (self-custody).
 * For self-custody, the merchant provides their own TRON address.
 * Idempotent — multiple calls return same account.
 */
export async function provisionCustodyAccount(
  accountId: string,
  tronAddress?: string
): Promise<string> {
  assertWalletEnabled();
  // Check if merchant already has a custody account
  const existing = await prisma.custodyAccount.findUnique({
    where: { accountId },
  });

  if (existing) {
    return existing.id;
  }

  if (!tronAddress) {
    throw new Error('TRON address is required for self-custody setup');
  }

  const provider = getProvider();

  // Validate and register the address
  const account = await provider.createAccount(accountId, tronAddress);

  // Store in database (no encrypted provider reference needed for self-custody)
  const custodyAccount = await prisma.custodyAccount.create({
    data: {
      accountId,
      providerName: 'self-custody',
      // For self-custody, store the address itself
      providerAccountIdEnc: encryptSecret(account.depositAddress),
      status: 'active',
    },
  });

  // Create initial balance records for USDT TRC20
  await prisma.merchantBalance.create({
    data: {
      custodyAccountId: custodyAccount.id,
      coin: 'USDT',
      network: 'TRC20',
      availableAmount: BigInt(0),
      pendingAmount: BigInt(0),
      reservedAmount: BigInt(0),
      totalReceived: BigInt(0),
    },
  });

  return custodyAccount.id;
}

/**
 * Get the deposit address for a merchant's custody account.
 */
export async function getDepositAddress(
  accountId: string
): Promise<string | null> {
  const custodyAccount = await prisma.custodyAccount.findUnique({
    where: { accountId },
  });

  if (!custodyAccount) {
    return null;
  }

  const provider = getProvider();
  const providerAccountId = decryptSecret(custodyAccount.providerAccountIdEnc);

  try {
    const account = await provider.getAccount(providerAccountId);
    return account.depositAddress;
  } catch (error) {
    console.error('Failed to get deposit address:', error);
    return null;
  }
}

/**
 * Monitor new deposits for a custody account.
 * Called periodically by cron job.
 */
export async function monitorDepositsForAccount(
  custodyAccountId: string
): Promise<{ processed: number; errors: string[] }> {
  assertWalletEnabled();
  const errors: string[] = [];
  let processed = 0;

  try {
    const custodyAccount = await prisma.custodyAccount.findUnique({
      where: { id: custodyAccountId },
    });

    if (!custodyAccount) {
      return { processed: 0, errors: ['Custody account not found'] };
    }

    const provider = getProvider();
    const providerAccountId = decryptSecret(custodyAccount.providerAccountIdEnc);

    // Get deposits from last 24 hours
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // List new deposits
    const deposits = await provider.listDeposits(
      providerAccountId,
      'USDT',
      'TRC20',
      since
    );

    for (const deposit of deposits) {
      try {
        // Skip if already recorded
        const existing = await prisma.deposit.findUnique({
          where: { txHash: deposit.txHash },
        });

        if (existing) {
          continue;
        }

        // Record the deposit
        const record = await prisma.deposit.create({
          data: {
            custodyAccountId,
            txHash: deposit.txHash,
            blockNumber: deposit.blockNumber,
            confirmations: deposit.confirmations,
            coin: 'USDT',
            network: 'TRC20',
            amount: deposit.amount,
            status: deposit.status,
            detectedAt: deposit.timestamp,
            confirmedAt: deposit.status === 'confirmed' ? new Date() : null,
            custodyDepositIdEnc: deposit.custodyDepositId
              ? encryptSecret(deposit.custodyDepositId)
              : null,
          },
        });

        // If confirmed, create ledger entry
        if (deposit.status === 'confirmed') {
          await recordDepositInLedger(custodyAccountId, record.id, deposit.amount);
        }

        processed++;
      } catch (error) {
        errors.push(
          `Failed to process deposit ${deposit.txHash}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }

    return { processed, errors };
  } catch (error) {
    return {
      processed,
      errors: [
        `Monitor failed: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
}

/**
 * Record a confirmed deposit in the ledger.
 */
async function recordDepositInLedger(
  custodyAccountId: string,
  depositId: string,
  amount: bigint
): Promise<void> {
  // Create ledger entries: debit asset:available, credit liability:pending (then move to available)
  // For simplicity, we directly credit available balance

  await prisma.ledgerEntry.create({
    data: {
      custodyAccountId,
      coin: 'USDT',
      network: 'TRC20',
      account: 'asset:available',
      debit: amount,
      credit: BigInt(0),
      referenceType: 'deposit',
      referenceId: depositId,
      description: 'Deposit received',
    },
  });

  // Update merchant balance view
  const balance = await prisma.merchantBalance.findUnique({
    where: {
      custodyAccountId_coin_network: {
        custodyAccountId,
        coin: 'USDT',
        network: 'TRC20',
      },
    },
  });

  if (balance) {
    await prisma.merchantBalance.update({
      where: { id: balance.id },
      data: {
        availableAmount: balance.availableAmount + amount,
        totalReceived: balance.totalReceived + amount,
        lastReconciled: new Date(),
      },
    });
  }
}

/**
 * Initiate a withdrawal request.
 */
export async function initiateWithdrawal(
  accountId: string,
  destinationAddress: string,
  amount: bigint,
  coin: string = 'USDT',
  network: string = 'TRC20'
): Promise<string> {
  assertWalletEnabled();
  // Find custody account
  const custodyAccount = await prisma.custodyAccount.findUnique({
    where: { accountId },
  });

  if (!custodyAccount) {
    throw new Error('Custody account not found');
  }

  // Check balance
  const balance = await prisma.merchantBalance.findUnique({
    where: {
      custodyAccountId_coin_network: {
        custodyAccountId: custodyAccount.id,
        coin,
        network,
      },
    },
  });

  if (!balance || balance.availableAmount < amount) {
    throw new Error('Insufficient available balance');
  }

  // Request withdrawal from provider
  const provider = getProvider();
  const providerAccountId = decryptSecret(custodyAccount.providerAccountIdEnc);

  const response = await provider.requestWithdrawal(
    providerAccountId,
    destinationAddress,
    amount,
    coin,
    network
  );

  // Create withdrawal record
  const withdrawal = await prisma.withdrawal.create({
    data: {
      custodyAccountId: custodyAccount.id,
      coin,
      network,
      destinationAddress,
      amount,
      networkFeeAmount: BigInt(0),  // TODO: Get from provider
      totalDebit: amount,
      status: 'pending',
      requestedBy: 'system',  // Will be updated to actual user
      providerWithdrawalIdEnc: encryptSecret(response.custodyWithdrawalId),
    },
  });

  // Debit reserved balance
  await prisma.ledgerEntry.create({
    data: {
      custodyAccountId: custodyAccount.id,
      coin,
      network,
      account: 'liability:reserved',
      debit: BigInt(0),
      credit: amount,
      referenceType: 'withdrawal',
      referenceId: withdrawal.id,
      description: 'Withdrawal initiated',
    },
  });

  // Update balance
  await prisma.merchantBalance.update({
    where: { id: balance.id },
    data: {
      availableAmount: balance.availableAmount - amount,
      reservedAmount: balance.reservedAmount + amount,
    },
  });

  return withdrawal.id;
}

/**
 * Approve a withdrawal (requires OWNER role).
 */
export async function approveWithdrawal(
  withdrawalId: string,
  approvingUserId: string
): Promise<void> {
  assertWalletEnabled();
  const withdrawal = await prisma.withdrawal.findUnique({
    where: { id: withdrawalId },
  });

  if (!withdrawal) {
    throw new Error('Withdrawal not found');
  }

  // Update status
  await prisma.withdrawal.update({
    where: { id: withdrawalId },
    data: {
      status: 'approved',
      approvedAt: new Date(),
      approvedBy: approvingUserId,
    },
  });

  // Call provider to approve
  const custodyAccount = await prisma.custodyAccount.findUnique({
    where: { id: withdrawal.custodyAccountId },
  });

  if (!custodyAccount) {
    throw new Error('Custody account not found');
  }

  const provider = getProvider();
  const providerAccountId = decryptSecret(custodyAccount.providerAccountIdEnc);
  const providerWithdrawalId = decryptSecret(withdrawal.providerWithdrawalIdEnc);

  await provider.approveWithdrawal(providerAccountId, providerWithdrawalId);
}

/**
 * Reject a withdrawal.
 */
export async function rejectWithdrawal(
  withdrawalId: string,
  reason: string
): Promise<void> {
  assertWalletEnabled();
  const withdrawal = await prisma.withdrawal.findUnique({
    where: { id: withdrawalId },
  });

  if (!withdrawal) {
    throw new Error('Withdrawal not found');
  }

  // Update status
  await prisma.withdrawal.update({
    where: { id: withdrawalId },
    data: {
      status: 'failed',
      failureReason: reason,
    },
  });

  // Reverse ledger entries and balance
  const balance = await prisma.merchantBalance.findUnique({
    where: {
      custodyAccountId_coin_network: {
        custodyAccountId: withdrawal.custodyAccountId,
        coin: withdrawal.coin,
        network: withdrawal.network,
      },
    },
  });

  if (balance) {
    await prisma.merchantBalance.update({
      where: { id: balance.id },
      data: {
        availableAmount: balance.availableAmount + withdrawal.amount,
        reservedAmount: balance.reservedAmount - withdrawal.amount,
      },
    });
  }

  // Create reversal ledger entry
  await prisma.ledgerEntry.create({
    data: {
      custodyAccountId: withdrawal.custodyAccountId,
      coin: withdrawal.coin,
      network: withdrawal.network,
      account: 'liability:reserved',
      debit: withdrawal.amount,
      credit: BigInt(0),
      referenceType: 'withdrawal',
      referenceId: withdrawalId,
      description: `Withdrawal rejected: ${reason}`,
    },
  });

  // Call provider to reject
  const custodyAccount = await prisma.custodyAccount.findUnique({
    where: { id: withdrawal.custodyAccountId },
  });

  if (!custodyAccount) {
    throw new Error('Custody account not found');
  }

  const provider = getProvider();
  const providerAccountId = decryptSecret(custodyAccount.providerAccountIdEnc);
  const providerWithdrawalId = decryptSecret(withdrawal.providerWithdrawalIdEnc);

  await provider.rejectWithdrawal(providerAccountId, providerWithdrawalId, reason);
}

/**
 * Get merchant balance.
 */
export async function getMerchantBalance(
  accountId: string,
  coin: string = 'USDT',
  network: string = 'TRC20'
) {
  const custodyAccount = await prisma.custodyAccount.findUnique({
    where: { accountId },
  });

  if (!custodyAccount) {
    return null;
  }

  return prisma.merchantBalance.findUnique({
    where: {
      custodyAccountId_coin_network: {
        custodyAccountId: custodyAccount.id,
        coin,
        network,
      },
    },
  });
}
