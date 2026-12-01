import Link from 'next/link';

export default function WalletPage() {
  return (
    <div className="card mx-auto max-w-2xl p-7">
      <h1 className="text-xl font-semibold text-white">Web3 wallet unavailable</h1>
      <p className="mt-2 text-sm text-ink-300">
        This wallet is being rebuilt. Do not send funds to any address it showed you. To accept
        crypto, add an address you control on the Wallets page.
      </p>
      <Link href="/dashboard/wallets" className="btn-ghost mt-5">Go to Wallets</Link>
    </div>
  );
}
