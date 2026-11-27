'use server';

import { requireTenant } from '@/lib/tenancy';
import { provisionCustodyAccount, getDepositAddress } from '@/lib/custody/operations';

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
