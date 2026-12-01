import { assertWalletEnabled } from '@/lib/wallet-disabled';
import { prisma } from '@/lib/db';
import { decryptSecret } from '@/lib/crypto';
import { EvmProvider, BitcoinProvider, SolanaProvider } from './multi-chain';
import { SelfCustodyProvider } from './self-custody';

/**
 * Multi-network operations layer.
 * Handles wallet provisioning, deposit monitoring, and balance tracking across multiple blockchains.
 */

export async function provisionMultiNetworkWallet(
  custodyAccountId: string,
  networkName: string,
  assetName: string,
  address: string,
) {
  assertWalletEnabled();
  const network = await prisma.supportedNetwork.findUnique({ where: { name: networkName } });
  const asset = await prisma.supportedAsset.findUnique({ where: { name: assetName } });

  if (!network || !asset) {
    throw new Error(`Network ${networkName} or asset ${assetName} not supported`);
  }

  const assetNetwork = await prisma.assetNetwork.findUnique({
    where: {
      assetId_networkId: {
        assetId: asset.id,
        networkId: network.id,
      },
    },
  });

  if (!assetNetwork) {
    throw new Error(`Asset ${assetName} not available on network ${networkName}`);
  }

  const wallet = await prisma.custodyWallet.upsert({
    where: {
      custodyAccountId_assetNetworkId: {
        custodyAccountId,
        assetNetworkId: assetNetwork.id,
      },
    },
    create: {
      custodyAccountId,
      assetNetworkId: assetNetwork.id,
      address,
      status: 'active',
      providerName: 'self-custody',
    },
    update: {
      address,
      status: 'active',
    },
  });

  return wallet;
}

export async function getMerchantWallets(custodyAccountId: string) {
  const wallets = await prisma.custodyWallet.findMany({
    where: { custodyAccountId },
    include: {
      assetNetwork: {
        include: {
          asset: true,
          network: true,
        },
      },
    },
  });

  return wallets;
}

export async function monitorDepositsForWallet(custodyWalletId: string) {
  assertWalletEnabled();
  const wallet = await prisma.custodyWallet.findUnique({
    where: { id: custodyWalletId },
    include: {
      assetNetwork: {
        include: {
          asset: true,
          network: true,
        },
      },
    },
  });

  if (!wallet) throw new Error('Wallet not found');

  const { assetNetwork } = wallet;
  const network = assetNetwork.network;
  const asset = assetNetwork.asset;

  let provider: any;

  switch (network.name) {
    case 'tron':
      provider = new SelfCustodyProvider();
      break;
    case 'ethereum':
    case 'polygon':
    case 'arbitrum':
    case 'base':
      provider = new EvmProvider(network.rpcEndpoint, network.name);
      if (assetNetwork.contractAddress) {
        provider.setContractAddress(asset.symbol, assetNetwork.contractAddress);
      }
      break;
    case 'bitcoin':
      provider = new BitcoinProvider(network.rpcEndpoint);
      break;
    case 'solana':
      provider = new SolanaProvider(network.rpcEndpoint);
      break;
    default:
      throw new Error(`Unsupported network: ${network.name}`);
  }

  // Get balance
  const balanceData = await provider.getBalance(wallet.address, asset.symbol);

  // Get deposits
  const deposits = await provider.listDeposits(wallet.address, asset.symbol);

  // Record new deposits
  for (const deposit of deposits) {
    const existing = await prisma.deposit.findUnique({ where: { txHash: deposit.txHash } });
    if (existing) continue;

    await prisma.deposit.create({
      data: {
        custodyAccountId: wallet.custodyAccountId,
        custodyWalletId,
        txHash: deposit.txHash,
        coin: asset.symbol,
        network: network.displayName,
        amount: deposit.amount,
        confirmations: deposit.confirmations,
        status: deposit.confirmations >= network.confirmations ? 'confirmed' : 'pending',
        detectedAt: deposit.timestamp,
        confirmedAt: deposit.confirmations >= network.confirmations ? new Date() : undefined,
      },
    });

    // Create ledger entries if confirmed
    if (deposit.confirmations >= network.confirmations) {
      await prisma.ledgerEntry.createMany({
        data: [
          {
            custodyAccountId: wallet.custodyAccountId,
            custodyWalletId,
            coin: asset.symbol,
            network: network.displayName,
            account: 'asset:available',
            debit: deposit.amount,
            referenceType: 'deposit',
            referenceId: deposit.txHash,
            description: `Deposit from ${network.displayName}`,
          },
        ],
      });

      // Update balance
      await prisma.merchantBalance.upsert({
        where: {
          custodyAccountId_coin_network: {
            custodyAccountId: wallet.custodyAccountId,
            coin: asset.symbol,
            network: network.displayName,
          },
        },
        create: {
          custodyAccountId: wallet.custodyAccountId,
          coin: asset.symbol,
          network: network.displayName,
          availableAmount: deposit.amount,
          totalReceived: deposit.amount,
        },
        update: {
          availableAmount: { increment: deposit.amount },
          totalReceived: { increment: deposit.amount },
        },
      });
    }
  }

  return {
    wallet,
    balance: balanceData.balance,
    depositsProcessed: deposits.length,
  };
}

export async function getTotalBalance(custodyAccountId: string) {
  const balances = await prisma.merchantBalance.findMany({
    where: { custodyAccountId },
  });

  return balances.reduce(
    (acc, b) => ({
      ...acc,
      [b.coin]: {
        available: (acc[b.coin]?.available || 0n) + b.availableAmount,
        pending: (acc[b.coin]?.pending || 0n) + b.pendingAmount,
      },
    }),
    {} as Record<string, { available: bigint; pending: bigint }>,
  );
}

export async function monitorAllMerchantWallets(custodyAccountId: string) {
  assertWalletEnabled();
  const wallets = await prisma.custodyWallet.findMany({
    where: { custodyAccountId },
  });

  const results = [];
  for (const wallet of wallets) {
    try {
      const result = await monitorDepositsForWallet(wallet.id);
      results.push(result);
    } catch (error) {
      console.error(`Failed to monitor wallet ${wallet.id}:`, error);
    }
  }

  return results;
}
