import { SelfCustodyProvider } from './self-custody';
import { env } from '../env';
import type { CustodyProvider } from './types';

let providerInstance: CustodyProvider | null = null;

/**
 * Get the configured custody provider instance.
 * Singleton per process.
 *
 * Currently uses self-custody (TRON RPC monitoring).
 * Can be swapped for Fireblocks/BitGo later via this factory.
 */
export function getProvider(): CustodyProvider {
  if (providerInstance) return providerInstance;

  const providerName = env.custody.provider;

  switch (providerName) {
    case 'self-custody':
    case 'tron-rpc':
      providerInstance = new SelfCustodyProvider();
      break;
    // TODO: Add Fireblocks, BitGo in future
    // case 'fireblocks':
    //   providerInstance = new FireblocksProvider();
    //   break;
    default:
      // Default to self-custody
      providerInstance = new SelfCustodyProvider();
  }

  return providerInstance!;
}

export type { CustodyProvider, CreateAccountResponse, DepositEvent } from './types';
