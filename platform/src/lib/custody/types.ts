/**
 * Custody provider abstraction layer.
 * Allows swapping between Fireblocks, BitGo, etc.
 */

export interface CreateAccountResponse {
  custodyAccountId: string;
  depositAddress: string;
  coin: string;
  network: string;
}

export interface AccountDetails {
  custodyAccountId: string;
  status: 'active' | 'suspended' | 'closed';
  depositAddress: string;
}

export interface DepositEvent {
  txHash: string;
  blockNumber: bigint;
  confirmations: number;
  amount: bigint;
  coin: string;
  network: string;
  timestamp: Date;
  status: 'pending' | 'confirmed' | 'failed';
  custodyDepositId?: string;
}

export interface DepositDetails extends DepositEvent {
  fromAddress?: string;
}

export interface WithdrawalResponse {
  custodyWithdrawalId: string;
  txHash?: string;
  status: 'pending' | 'signing' | 'broadcast' | 'confirmed';
}

export interface WithdrawalDetails extends WithdrawalResponse {
  amount: bigint;
  fee: bigint;
  failureReason?: string;
  confirmedAt?: Date;
}

export interface BalanceDetails {
  available: bigint;
  pending: bigint;
  coin: string;
  network: string;
}

export interface CustodyProvider {
  /**
   * Create a new custody account for a merchant.
   * Should be idempotent — creating twice returns same account.
   */
  createAccount(
    merchantId: string,
    metadata?: Record<string, any>
  ): Promise<CreateAccountResponse>;

  /**
   * Get custody account details.
   */
  getAccount(custodyAccountId: string): Promise<AccountDetails>;

  /**
   * List deposits since a given timestamp.
   */
  listDeposits(
    custodyAccountId: string,
    coin: string,
    network: string,
    since?: Date
  ): Promise<DepositEvent[]>;

  /**
   * Get specific deposit by blockchain transaction hash.
   */
  getDeposit(
    custodyAccountId: string,
    txHash: string
  ): Promise<DepositDetails>;

  /**
   * Request a withdrawal.
   */
  requestWithdrawal(
    custodyAccountId: string,
    destinationAddress: string,
    amount: bigint,
    coin: string,
    network: string
  ): Promise<WithdrawalResponse>;

  /**
   * Approve a withdrawal (dual signature).
   */
  approveWithdrawal(
    custodyAccountId: string,
    custodyWithdrawalId: string
  ): Promise<void>;

  /**
   * Reject a withdrawal.
   */
  rejectWithdrawal(
    custodyAccountId: string,
    custodyWithdrawalId: string,
    reason: string
  ): Promise<void>;

  /**
   * Get withdrawal status.
   */
  getWithdrawal(
    custodyAccountId: string,
    custodyWithdrawalId: string
  ): Promise<WithdrawalDetails>;

  /**
   * Get account balance.
   */
  getBalance(
    custodyAccountId: string,
    coin: string,
    network: string
  ): Promise<BalanceDetails>;

  /**
   * Verify webhook signature from provider.
   */
  verifyWebhookSignature(payload: Buffer, signature: string): boolean;
}
