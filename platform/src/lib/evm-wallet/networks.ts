export type EvmToken = { symbol: string; address: string; decimals: number };

export type EvmNetwork = {
  id: string;
  name: string;
  chainId: number;
  symbol: string;
  rpcUrl: string;
  explorer: string | null;
  testnet: boolean;
  tokens: EvmToken[];
  // How far back eth_getLogs may look on the public RPC.
  logLookback: number;
};

const TESTNETS: EvmNetwork[] = [
  {
    id: 'sepolia',
    name: 'Ethereum Sepolia',
    chainId: 11155111,
    symbol: 'SepoliaETH',
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    explorer: 'https://sepolia.etherscan.io',
    testnet: true,
    tokens: [{ symbol: 'USDC', address: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', decimals: 6 }],
    logLookback: 4_900,
  },
  {
    id: 'amoy',
    name: 'Polygon Amoy',
    chainId: 80002,
    symbol: 'POL',
    rpcUrl: 'https://polygon-amoy-bor-rpc.publicnode.com',
    explorer: 'https://amoy.polygonscan.com',
    testnet: true,
    tokens: [{ symbol: 'USDC', address: '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582', decimals: 6 }],
    logLookback: 9_900,
  },
];

// A local chain (hardhat / anvil) for exercising sends in development only.
const LOCAL: EvmNetwork = {
  id: 'local',
  name: 'Local dev chain',
  chainId: 31337,
  symbol: 'ETH',
  rpcUrl: 'http://127.0.0.1:8545',
  explorer: null,
  testnet: true,
  tokens: process.env.NEXT_PUBLIC_DEV_USDC
    ? [{ symbol: 'USDC', address: process.env.NEXT_PUBLIC_DEV_USDC, decimals: 6 }]
    : [],
  logLookback: 9_900,
};

export const EVM_NETWORKS: EvmNetwork[] =
  process.env.NODE_ENV === 'development' ? [...TESTNETS, LOCAL] : TESTNETS;

export function findNetwork(id: string): EvmNetwork | undefined {
  return EVM_NETWORKS.find((n) => n.id === id);
}

export function txUrl(network: EvmNetwork, hash: string): string | null {
  return network.explorer ? `${network.explorer}/tx/${hash}` : null;
}

export const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
];
