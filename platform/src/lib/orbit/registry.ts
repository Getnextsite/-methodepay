import type { ChainId } from '../chain/networks';

/**
 * The networks and tokens ORBIT knows. Pure data, kept in code on purpose: a
 * wrong contract address here would accept fake tokens, so a change has to be
 * reviewed, and `npm run orbit:check` compares every entry with the chain
 * itself (symbol and decimals).
 *
 * A token is its contract or mint address on one network, never its ticker:
 * anyone can deploy a token called USDT.
 */

export type OrbitToken = { coin: string; address: string; decimals: number };

export type OrbitNetwork = {
  id: ChainId | 'solana';
  name: string;
  family: 'utxo' | 'evm' | 'tron' | 'solana';
  /** EIP-155 id; null where the chain has none. */
  chainId: number | null;
  native: { coin: string; decimals: number };
  /** Blocks on top of the payment's before it is treated as settled. */
  confirmations: number;
  explorerTx: string;
  tokens: OrbitToken[];
  /** False while payments on it cannot be read yet: never promised to anyone. */
  verifiable: boolean;
};

export const ORBIT_NETWORKS: OrbitNetwork[] = [
  {
    id: 'btc', name: 'Bitcoin', family: 'utxo', chainId: null, native: { coin: 'BTC', decimals: 8 },
    confirmations: 1, explorerTx: 'https://mempool.space/tx/', tokens: [], verifiable: true,
  },
  {
    id: 'ltc', name: 'Litecoin', family: 'utxo', chainId: null, native: { coin: 'LTC', decimals: 8 },
    confirmations: 2, explorerTx: 'https://litecoinspace.org/tx/', tokens: [], verifiable: true,
  },
  {
    id: 'eth', name: 'Ethereum', family: 'evm', chainId: 1, native: { coin: 'ETH', decimals: 18 },
    confirmations: 6, explorerTx: 'https://etherscan.io/tx/', verifiable: true,
    tokens: [
      { coin: 'USDT', address: '0xdac17f958d2ee523a2206206994597c13d831ec7', decimals: 6 },
      { coin: 'USDC', address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', decimals: 6 },
    ],
  },
  {
    id: 'bsc', name: 'BNB Smart Chain', family: 'evm', chainId: 56, native: { coin: 'BNB', decimals: 18 },
    confirmations: 10, explorerTx: 'https://bscscan.com/tx/', verifiable: true,
    // 18 decimals here, not 6 as on the other chains.
    tokens: [
      { coin: 'USDT', address: '0x55d398326f99059ff775485246999027b3197955', decimals: 18 },
      { coin: 'USDC', address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 },
    ],
  },
  {
    id: 'polygon', name: 'Polygon', family: 'evm', chainId: 137, native: { coin: 'POL', decimals: 18 },
    confirmations: 30, explorerTx: 'https://polygonscan.com/tx/', verifiable: true,
    tokens: [
      // Renamed USDT0 on Polygon; the same contract as before.
      { coin: 'USDT', address: '0xc2132d05d31c914a87c6611c10748aeb04b58e8f', decimals: 6 },
      { coin: 'USDC', address: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', decimals: 6 },
      { coin: 'USDC', address: '0x2791bca1f2de4661ed88a30c99a7a9449aa84174', decimals: 6 },
    ],
  },
  {
    id: 'tron', name: 'TRON', family: 'tron', chainId: null, native: { coin: 'TRX', decimals: 6 },
    confirmations: 19, explorerTx: 'https://tronscan.org/#/transaction/', verifiable: true,
    tokens: [
      { coin: 'USDT', address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', decimals: 6 },
      { coin: 'USDC', address: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8', decimals: 6 },
    ],
  },
  {
    id: 'solana', name: 'Solana', family: 'solana', chainId: null, native: { coin: 'SOL', decimals: 9 },
    confirmations: 32, explorerTx: 'https://solscan.io/tx/', verifiable: false,
    tokens: [
      { coin: 'USDT', address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6 },
      { coin: 'USDC', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6 },
    ],
  },
];

const BY_ID = new Map(ORBIT_NETWORKS.map((n) => [n.id, n]));

export function orbitNetwork(id: OrbitNetwork['id']): OrbitNetwork {
  const n = BY_ID.get(id);
  if (!n) throw new Error(`Unknown network ${id}`);
  return n;
}

/** The token at this contract, or null. EVM addresses ignore case; the others do not. */
export function tokenAt(id: OrbitNetwork['id'], contract: string): OrbitToken | null {
  const n = orbitNetwork(id);
  const a = n.family === 'evm' ? contract.toLowerCase() : contract;
  return n.tokens.find((t) => t.address === a) ?? null;
}
