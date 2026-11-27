'use client';

import { useState } from 'react';
import { setupCustodyWalletAction } from './actions';

export default function WalletPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tronAddress, setTronAddress] = useState('');
  const [wallet, setWallet] = useState<{
    custodyAccountId: string;
    depositAddress: string;
  } | null>(null);

  const handleSetupWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tronAddress.trim()) {
      setError('Please enter a TRON address');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await setupCustodyWalletAction(tronAddress);
      if (result.success) {
        setWallet(result as any);
      } else {
        setError(result.error || 'Failed to setup wallet');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Web3 Wallet</h1>
        <p className="text-gray-600">Manage your TRON USDT wallet and deposits</p>
      </div>

      {error && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
          {error}
        </div>
      )}

      {!wallet ? (
        <form onSubmit={handleSetupWallet} className="bg-white rounded-lg shadow p-6 border border-gray-200">
          <h2 className="text-xl font-semibold mb-4">Setup Custody Wallet</h2>
          <p className="text-gray-600 mb-6">
            Enter your TRON address to create a custody account for receiving USDT deposits.
          </p>
          <div className="mb-6">
            <label htmlFor="tronAddress" className="block text-sm font-medium text-gray-700 mb-2">
              TRON Address
            </label>
            <input
              id="tronAddress"
              type="text"
              placeholder="T... (34 characters)"
              value={tronAddress}
              onChange={(e) => setTronAddress(e.target.value)}
              disabled={loading}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg font-mono text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-gray-100"
            />
            <p className="mt-2 text-xs text-gray-500">
              Your TRON address should start with "T" and be 34 characters long.
            </p>
          </div>
          <button
            type="submit"
            disabled={loading || !tronAddress.trim()}
            className="bg-teal-600 hover:bg-teal-700 disabled:bg-gray-400 text-white px-6 py-2 rounded-lg font-medium transition"
          >
            {loading ? 'Setting up...' : 'Setup Wallet'}
          </button>
        </form>
      ) : (
        <div className="space-y-6">
          <div className="bg-white rounded-lg shadow p-6 border border-gray-200">
            <h2 className="text-xl font-semibold mb-4">Wallet Details</h2>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-gray-600">Custody Account ID</label>
                <div className="mt-1 p-3 bg-gray-50 rounded font-mono text-sm break-all">
                  {wallet.custodyAccountId}
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600">Deposit Address (TRON)</label>
                <div className="mt-1 p-3 bg-gray-50 rounded font-mono text-sm break-all">
                  {wallet.depositAddress}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
            <h3 className="font-semibold text-blue-900 mb-2">📝 Next Steps</h3>
            <ol className="text-sm text-blue-800 space-y-2 list-decimal list-inside">
              <li>Send TRON USDT to the deposit address above</li>
              <li>Monitor deposits via the cron job (runs every 30 minutes)</li>
              <li>View transaction history below</li>
            </ol>
          </div>

          <div className="bg-white rounded-lg shadow p-6 border border-gray-200">
            <h2 className="text-xl font-semibold mb-4">Transaction History</h2>
            <p className="text-gray-600 text-center py-8">
              No transactions yet. Send TRON USDT to your deposit address to get started.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
