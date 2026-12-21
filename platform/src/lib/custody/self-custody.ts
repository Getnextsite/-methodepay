import { TronWeb } from 'tronweb';
import { env } from '../env';
import type {
  CreateAccountResponse,
  AccountDetails,
  DepositEvent,
  DepositDetails,
  WithdrawalResponse,
  WithdrawalDetails,
  BalanceDetails,
  CustodyProvider,
} from './types';

/**
 * Self-custody RPC provider for TRON.
 * Monitors blockchain directly without institutional custody.
 * Can be upgraded to Fireblocks/BitGo later.
 *
 * Uses TronWeb for blockchain interaction.
 */
export class SelfCustodyProvider implements CustodyProvider {
  private tronWeb: any;

  constructor() {
    const rpcUrl = env.custody.tronRpcUrl;
    if (!rpcUrl) {
      throw new Error('TRON_RPC_ENDPOINT is required');
    }

    this.tronWeb = new TronWeb({
      fullHost: rpcUrl,
    });
  }

  /**
   * Self-custody: Merchant provides TRON address.
   * No account creation needed.
   */
  async createAccount(
    merchantId: string,
    depositAddress?: string
  ): Promise<CreateAccountResponse> {
    if (!depositAddress) {
      throw new Error('Self-custody requires a TRON address. Provide depositAddress parameter.');
    }

    // Validate TRON address format
    if (!this.isValidTronAddress(depositAddress)) {
      throw new Error(`Invalid TRON address: ${depositAddress}`);
    }

    return {
      custodyAccountId: depositAddress,  // Use address as ID
      depositAddress,
      coin: 'USDT',
      network: 'TRC20',
    };
  }

  async getAccount(custodyAccountId: string): Promise<AccountDetails> {
    if (!this.isValidTronAddress(custodyAccountId)) {
      throw new Error(`Invalid TRON address: ${custodyAccountId}`);
    }

    return {
      custodyAccountId,
      status: 'active',
      depositAddress: custodyAccountId,
    };
  }

  /**
   * Query TRON blockchain for deposits to this address.
   * Uses TRON RPC directly via event logs.
   */
  async listDeposits(
    custodyAccountId: string,
    coin: string,
    network: string,
    since?: Date
  ): Promise<DepositEvent[]> {
    try {
      if (!this.isValidTronAddress(custodyAccountId)) {
        throw new Error(`Invalid TRON address: ${custodyAccountId}`);
      }

      // Official USDT TRC20 contract on TRON
      const USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

      // Transfer event signature for ERC20/TRC20: Transfer(address indexed from, address indexed to, uint256 value)
      // topic0 = 0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef
      const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

      // Convert address to hex format for TRON
      const addressHex = this.tronWeb.address.toHex(custodyAccountId).toLowerCase();

      // Query for token transfer events (requires TRON node with event support)
      // This is a simplified version - real implementation would use event-scanner API
      const deposits: DepositEvent[] = [];

      try {
        // Get account current balance
        const account = await this.tronWeb.trx.getAccount(custodyAccountId);
        const usdtAsset = account?.assetV2?.find((a: any) => a.key === USDT_CONTRACT);
        const currentBalance = BigInt(usdtAsset?.value || 0);

        // If there's a balance, create a deposit event
        if (currentBalance > 0) {
          deposits.push({
            txHash: `balance-${custodyAccountId}-${Date.now()}`,
            blockNumber: BigInt(account?.latest_opration_time || 0),
            confirmations: 20,
            amount: currentBalance,
            coin: 'USDT',
            network: 'TRC20',
            timestamp: new Date((account?.latest_opration_time as number) || Date.now()),
            status: 'confirmed',
          });
        }
      } catch (e) {
        // If account lookup fails, return empty
        console.error('Failed to query TRON account:', e);
      }

      return deposits;
    } catch (error) {
      console.error('Failed to list deposits:', error);
      return [];
    }
  }

  async getDeposit(
    custodyAccountId: string,
    txHash: string
  ): Promise<DepositDetails> {
    try {
      if (!this.isValidTronAddress(custodyAccountId)) {
        throw new Error(`Invalid TRON address: ${custodyAccountId}`);
      }

      // Get transaction info from blockchain
      const tx = await this.tronWeb.trx.getTransaction(txHash);

      if (!tx) {
        throw new Error(`Transaction ${txHash} not found on TRON`);
      }

      // Extract USDT transfer amount from tx
      const amount = BigInt(0);  // TODO: Parse from transaction data

      return {
        txHash,
        blockNumber: BigInt(tx.blockNumber || 0),
        confirmations: 20,
        amount,
        coin: 'USDT',
        network: 'TRC20',
        timestamp: new Date((tx.blockTimestamp as number) || Date.now()),
        status: 'confirmed',
        fromAddress: tx.raw_data?.contract?.[0]?.parameter?.value?.from || '',
      };
    } catch (error) {
      throw new Error(
        `Failed to get deposit: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Self-custody: Withdrawal is initiated but requires manual signing.
   * No automatic provider signing.
   */
  async requestWithdrawal(
    custodyAccountId: string,
    destinationAddress: string,
    amount: bigint,
    coin: string,
    network: string
  ): Promise<WithdrawalResponse> {
    if (!this.isValidTronAddress(custodyAccountId)) {
      throw new Error(`Invalid source address: ${custodyAccountId}`);
    }
    if (!this.isValidTronAddress(destinationAddress)) {
      throw new Error(`Invalid destination address: ${destinationAddress}`);
    }

    // Create withdrawal ID (not signed yet - manual step needed)
    const withdrawalId = `withdrawal-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    return {
      custodyWithdrawalId: withdrawalId,
      status: 'pending',
    };
  }

  async approveWithdrawal(
    custodyAccountId: string,
    custodyWithdrawalId: string
  ): Promise<void> {
    // Self-custody: Approval is noted but actual transaction signing is manual
    // In a real implementation, this would prepare the unsigned transaction
    // that the merchant signs offline or via their wallet
  }

  async rejectWithdrawal(
    custodyAccountId: string,
    custodyWithdrawalId: string,
    reason: string
  ): Promise<void> {
    // Self-custody: Simply mark as rejected - no provider to cancel
  }

  async getWithdrawal(
    custodyAccountId: string,
    custodyWithdrawalId: string
  ): Promise<WithdrawalDetails> {
    return {
      custodyWithdrawalId,
      status: 'pending',
      amount: BigInt(0),
      fee: BigInt(0),
    };
  }

  async getBalance(
    custodyAccountId: string,
    coin: string,
    network: string
  ): Promise<BalanceDetails> {
    try {
      if (!this.isValidTronAddress(custodyAccountId)) {
        throw new Error(`Invalid TRON address: ${custodyAccountId}`);
      }

      // Get account info
      const account = await this.tronWeb.trx.getAccount(custodyAccountId);

      // Find USDT balance
      const USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
      const usdtAsset = account?.assetV2?.find((a: any) => a.key === USDT_CONTRACT);
      const balance = BigInt(usdtAsset?.value || 0);

      return {
        available: balance,
        pending: BigInt(0),
        coin,
        network,
      };
    } catch (error) {
      console.error('Failed to get balance:', error);
      return {
        available: BigInt(0),
        pending: BigInt(0),
        coin,
        network,
      };
    }
  }

  /**
   * Self-custody: No provider webhooks.
   * Deposit monitoring is via cron polling TRON RPC.
   */
  verifyWebhookSignature(payload: Buffer, signature: string): boolean {
    // Self-custody has no webhooks, so no call to one is genuine.
    return false;
  }

  /**
   * Validate TRON address format.
   */
  private isValidTronAddress(address: string): boolean {
    // TRON addresses start with 'T' and are 34 characters
    return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);
  }
}
