export type EvmNetwork = {
  id: string;
  name: string;
  chainId: number;
  symbol: string;
  rpcUrl: string;
  explorer: string | null;
  testnet: boolean;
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
  },
  {
    id: 'amoy',
    name: 'Polygon Amoy',
    chainId: 80002,
    symbol: 'POL',
    rpcUrl: 'https://polygon-amoy-bor-rpc.publicnode.com',
    explorer: 'https://amoy.polygonscan.com',
    testnet: true,
  },
];

// A local chain (anvil / hardhat / ganache) for exercising sends in development only.
const LOCAL: EvmNetwork = {
  id: 'local',
  name: 'Local dev chain',
  chainId: 31337,
  symbol: 'ETH',
  rpcUrl: 'http://127.0.0.1:8545',
  explorer: null,
  testnet: true,
};

export const EVM_NETWORKS: EvmNetwork[] =
  process.env.NODE_ENV === 'development' ? [...TESTNETS, LOCAL] : TESTNETS;

export function txUrl(network: EvmNetwork, hash: string): string | null {
  return network.explorer ? `${network.explorer}/tx/${hash}` : null;
}
