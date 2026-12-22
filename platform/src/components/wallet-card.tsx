import { cookies } from 'next/headers';
import Link from 'next/link';
import QRCode from 'qrcode';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/money';
import { coinInfo, networkInfo } from '@/lib/crypto-catalog';
import { readBalances } from '@/lib/orbit/balances';
import { showUnits } from '@/lib/orbit/units';
import { WalletFace, type FaceToken, type ReceiveAddress } from './wallet-face';

/**
 * The merchant's own addresses, shown the way a wallet app shows them. It only
 * looks: there is no Send, because sending needs keys we never hold.
 */

const SHOWN = 5;
/** Less than the full page waits: this sits on the screen opened most. */
const PATIENCE_MS = 8_000;

export async function WalletCard({ accountId }: { accountId: string }) {
  const saved = await prisma.wallet.findMany({
    where: { accountId, retiredAt: null },
    orderBy: [{ sortOrder: 'asc' }, { coin: 'asc' }, { priority: 'asc' }, { createdAt: 'asc' }],
    select: { coin: true, network: true, address: true, label: true },
  });

  if (!saved.length) {
    return (
      <section aria-label="Wallet" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-br from-[#0f3b33] to-[#1f8a62] p-6 text-[#fff]">
        <div>
          <h2 className="text-[15px] font-semibold">Your wallet</h2>
          <p className="mt-1 max-w-lg text-[13px] text-[#d5ebe1]">Add the crypto addresses you want to be paid at, and their balances show here. No recovery phrase or private key is ever needed.</p>
        </div>
        <Link href="/dashboard/wallets" className="rounded-full bg-[#fff] px-4 py-2 text-[13px] font-semibold text-[#0f3b33] hover:bg-[#e6f2ec]">
          Add an address
        </Link>
      </section>
    );
  }

  const [b, jar, receive] = await Promise.all([
    readBalances(saved, PATIENCE_MS),
    cookies(),
    Promise.all(
      saved.map(async (w): Promise<ReceiveAddress> => ({
        coin: w.coin,
        network: networkInfo(w.coin, w.network)?.label ?? w.network,
        label: w.label,
        address: w.address,
        qr: await QRCode.toDataURL(w.address, { margin: 1, width: 180 }).catch(() => null),
      })),
    ),
  ]);

  const tokens = b.coins.map((c): FaceToken => {
    const info = coinInfo(c.coin);
    const unread = c.addresses.filter((a) => a.units === null).length;
    const nothing = unread === c.addresses.length;
    return {
      coin: c.coin,
      name: info?.name ?? c.coin,
      color: info?.color ?? '#64748b',
      glyph: info?.glyph ?? c.coin.slice(0, 1),
      networks: [...new Set(c.addresses.map((a) => a.networkName))].join(' · '),
      amount: nothing ? null : `${unread ? 'at least ' : ''}${showUnits(c.units, c.decimals)} ${c.coin}`,
      value: nothing || c.usdCents === null ? null : formatMoney(c.usdCents, 'USD'),
    };
  });
  const known = b.coins.some((c) => c.usdCents !== null && c.addresses.some((a) => a.units !== null));
  const missing = b.coins.some((c) => (c.usdCents === null && c.units > 0n) || c.addresses.some((a) => a.units === null));
  const outside = [...new Set(b.unsupported.map((w) => w.coin))].join(', ');
  const note = [
    missing ? 'Some balances could not be read right now and are not in the total.' : '',
    outside ? `Not included: ${outside}, on networks MethodePay cannot read yet.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <WalletFace
      total={known ? formatMoney(b.totalUsdCents, 'USD') : null}
      atLeast={!b.complete}
      note={note}
      tokens={tokens.slice(0, SHOWN)}
      more={Math.max(0, tokens.length - SHOWN)}
      receive={receive}
      startHidden={jar.get('mp_hide_balance')?.value === '1'}
    />
  );
}

export function WalletCardLoading() {
  return (
    <section role="status" className="rounded-2xl bg-gradient-to-br from-[#0f3b33] to-[#1f8a62] p-6 text-[#fff]">
      <p className="text-[13px] text-[#d5ebe1]">Wallet balance</p>
      <div aria-hidden className="mt-2 h-10 w-48 animate-pulse rounded-lg bg-[#ffffff2e]" />
      <p className="mt-4 text-[13px] text-[#d5ebe1]">Reading your addresses on the blockchain…</p>
    </section>
  );
}
