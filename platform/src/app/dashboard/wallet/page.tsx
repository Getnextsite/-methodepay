import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { PageHeader } from '@/components/ui';
import { WalletClient, type SentTx } from './wallet-client';

export const metadata: Metadata = { title: 'Wallet' };
export const dynamic = 'force-dynamic';

export default async function WalletPage() {
  const { account, role } = await requireTenant();
  const wallet = await prisma.web3Wallet.findFirst({
    where: { accountId: account.id, status: 'active' },
    select: {
      address: true,
      privateKeyEnc: true,
      transactions: { orderBy: { initiatedAt: 'desc' }, take: 50 },
    },
  });

  const sent: SentTx[] =
    wallet?.transactions.map((t) => ({
      hash: t.txHash,
      network: t.network,
      to: t.toAddress,
      asset: t.fromAsset,
      amount: t.fromAmount.toString(),
      fee: t.gasFeePaid.toString(),
      status: t.status,
      at: t.initiatedAt.toISOString(),
    })) ?? [];

  return (
    <>
      <PageHeader
        title="Wallet"
        description="A wallet only you control. Your key is created and encrypted in this browser with your password; MethodePay stores only the encrypted copy and cannot move your funds."
      />
      <WalletClient
        wallet={wallet ? { address: wallet.address, keystore: wallet.privateKeyEnc } : null}
        sent={sent}
        canEdit={role === 'OWNER' || role === 'ADMIN'}
        canRemove={role === 'OWNER'}
      />
    </>
  );
}
