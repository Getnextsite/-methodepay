import { ethers } from 'ethers';
import { solanaKey } from '../orbit/solana-key';

export interface DepositEvent {
  txHash: string;
  amount: bigint;
  coin: string;
  network: string;
  confirmations: number;
  timestamp: Date;
}

export interface BalanceDetails {
  balance: bigint;
  network: string;
  coin: string;
  decimals: number;
}

// Ethereum/Polygon/Arbitrum/Base Provider (EVM-compatible)
export class EvmProvider {
  private provider: ethers.JsonRpcProvider;
  private network: string;
  private contractAddresses: Map<string, string>;

  constructor(rpcUrl: string, network: string) {
    this.provider = new ethers.JsonRpcProvider(rpcUrl);
    this.network = network;
    this.contractAddresses = new Map();
  }

  setContractAddress(coin: string, address: string) {
    this.contractAddresses.set(coin.toLowerCase(), address);
  }

  async getBalance(address: string, coin: string): Promise<BalanceDetails> {
    try {
      const coinLower = coin.toLowerCase();

      if (coinLower === 'eth' || coinLower === 'matic' || coinLower === 'arb') {
        const balance = await this.provider.getBalance(address);
        return {
          balance,
          network: this.network,
          coin,
          decimals: 18,
        };
      }

      const contractAddress = this.contractAddresses.get(coinLower);
      if (!contractAddress) throw new Error(`No contract address for ${coin}`);

      const erc20Abi = ['function balanceOf(address) public view returns (uint256)'];
      const contract = new ethers.Contract(contractAddress, erc20Abi, this.provider);
      const balance = await contract.balanceOf(address);

      return {
        balance: BigInt(balance.toString()),
        network: this.network,
        coin,
        decimals: 6,
      };
    } catch (error) {
      console.error(`Error getting ${coin} balance on ${this.network}:`, error);
      throw error;
    }
  }

  async listDeposits(address: string, coin: string, since?: Date): Promise<DepositEvent[]> {
    try {
      const coinLower = coin.toLowerCase();
      const deposits: DepositEvent[] = [];

      if (coinLower === 'eth' || coinLower === 'matic') {
        const currentBlock = await this.provider.getBlockNumber();
        const filter = {
          address,
          fromBlock: Math.max(0, currentBlock - 5760), // ~24 hours
          toBlock: 'latest',
        };

        const logs = await this.provider.getLogs(filter);
        for (const log of logs) {
          const block = await this.provider.getBlock(log.blockNumber);
          deposits.push({
            txHash: log.transactionHash,
            amount: BigInt(log.data),
            coin,
            network: this.network,
            confirmations: currentBlock - (log.blockNumber || 0),
            timestamp: new Date((block?.timestamp ?? 0) * 1000),
          });
        }
      }

      return deposits;
    } catch (error) {
      console.error(`Error listing deposits on ${this.network}:`, error);
      return [];
    }
  }
}

/** GET and read JSON; a non-2xx answer is an error, as it was with axios. */
async function getJson(url: string): Promise<{ data: any }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return { data: await res.json() };
}

// Bitcoin Provider
export class BitcoinProvider {
  private baseUrl: string;

  constructor(baseUrl: string = 'https://blockstream.info/api') {
    this.baseUrl = baseUrl;
  }

  async getBalance(address: string): Promise<BalanceDetails> {
    try {
      const response = await getJson(`${this.baseUrl}/address/${encodeURIComponent(address)}`);
      const balance = BigInt(response.data.chain_stats.funded_txo_sum - response.data.chain_stats.spent_txo_sum);

      return {
        balance,
        network: 'bitcoin',
        coin: 'BTC',
        decimals: 8,
      };
    } catch (error) {
      console.error('Error getting Bitcoin balance:', error);
      throw error;
    }
  }

  async listDeposits(address: string, since?: Date): Promise<DepositEvent[]> {
    try {
      const response = await getJson(`${this.baseUrl}/address/${encodeURIComponent(address)}`);
      const deposits: DepositEvent[] = [];

      for (const tx of response.data.txs || []) {
        for (const output of tx.vout || []) {
          if (output.scriptpubkey_address === address) {
            deposits.push({
              txHash: tx.txid,
              amount: BigInt(output.value),
              coin: 'BTC',
              network: 'bitcoin',
              confirmations: response.data.chain_stats.tx_count - tx.status.block_height,
              timestamp: new Date(tx.status.block_time * 1000),
            });
          }
        }
      }

      return deposits;
    } catch (error) {
      console.error('Error listing Bitcoin deposits:', error);
      return [];
    }
  }
}

// Solana Provider
export class SolanaProvider {
  constructor(private rpcUrl: string = 'https://api.mainnet-beta.solana.com') {}

  private async call<T>(method: string, params: unknown[]): Promise<T> {
    const res = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json()) as { result?: T; error?: { message: string } };
    if (!res.ok || json.error) throw new Error(json.error?.message ?? `Solana RPC answered ${res.status}`);
    return json.result as T;
  }

  async getBalance(address: string): Promise<BalanceDetails> {
    try {
      solanaKey(address);
      const balance = (await this.call<{ value: number }>('getBalance', [address])).value;

      return {
        balance: BigInt(balance),
        network: 'solana',
        coin: 'SOL',
        decimals: 9,
      };
    } catch (error) {
      console.error('Error getting Solana balance:', error);
      throw error;
    }
  }

  async listDeposits(address: string, since?: Date): Promise<DepositEvent[]> {
    try {
      solanaKey(address);
      const signatures = await this.call<{ signature: string; confirmationStatus?: string }[]>('getSignaturesForAddress', [address, { limit: 10 }]);
      const deposits: DepositEvent[] = [];

      for (const sig of signatures) {
        const tx = await this.call<{ blockTime: number | null; meta: { preBalances: number[]; postBalances: number[] } | null } | null>('getTransaction', [sig.signature, { maxSupportedTransactionVersion: 0 }]);
        if (!tx) continue;

        const amount = tx.meta?.postBalances?.[0] || 0;
        const preAmount = tx.meta?.preBalances?.[0] || 0;

        if (amount > preAmount) {
          deposits.push({
            txHash: sig.signature,
            amount: BigInt(amount - preAmount),
            coin: 'SOL',
            network: 'solana',
            confirmations: sig.confirmationStatus === 'finalized' ? 32 : 0,
            timestamp: new Date((tx.blockTime ?? 0) * 1000),
          });
        }
      }

      return deposits;
    } catch (error) {
      console.error('Error listing Solana deposits:', error);
      return [];
    }
  }
}
