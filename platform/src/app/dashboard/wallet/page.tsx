import type { Metadata } from 'next';
import { requireTenant } from '@/lib/tenancy';
import { prisma } from '@/lib/db';
import { PageHeader } from '@/components/ui';
import { WalletClient } from './wallet-client';

export const metadata: Metadata = { title: 'Wallet' };
export const dynamic = 'force-dynamic';

export default async function WalletPage() {
  const { account, role } = await requireTenant();
  const wallet = await prisma.web3Wallet.findFirst({
    where: { accountId: account.id, status: 'active' },
    select: { address: true, privateKeyEnc: true },
  });

  return (
    <>
      <PageHeader
        title="Wallet"
        description="A wallet only you control. Your key is created and encrypted in this browser with your password; MethodePay stores only the encrypted copy and cannot move your funds."
      />
      <WalletClient
        wallet={wallet ? { address: wallet.address, keystore: wallet.privateKeyEnc } : null}
        canEdit={role === 'OWNER' || role === 'ADMIN'}
        canRemove={role === 'OWNER'}
      />
    </>
  );
}
