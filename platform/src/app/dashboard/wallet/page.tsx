'use client';

import { useState, useEffect } from 'react';
import { setupCustodyWalletAction, getWalletDataAction, triggerDepositMonitoringAction } from './actions';

export default function WalletPage() {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tronAddress, setTronAddress] = useState('');
  const [wallet, setWallet] = useState<{
    custodyAccountId: string;
    depositAddress: string;
  } | null>(null);
  const [walletData, setWalletData] = useState<any>(null);

  useEffect(() => {
    // Load wallet data on mount
    loadWalletData();
  }, []);

  const loadWalletData = async () => {
    setRefreshing(true);
    try {
      const result = await getWalletDataAction();
      if (result.success) {
        setWallet({
          custodyAccountId: result.custodyAccount.id,
          depositAddress: result.custodyAccount.address,
        });
        setWalletData(result);
      }
    } catch (err) {
      console.error('Failed to load wallet data:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const handleRefreshDeposits = async () => {
    setRefreshing(true);
    try {
      await triggerDepositMonitoringAction();
      // Reload wallet data
      await loadWalletData();
    } catch (err) {
      setError('Failed to refresh deposits');
    } finally {
      setRefreshing(false);
    }
  };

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
          {/* Balance Card */}
          <div className="bg-gradient-to-r from-teal-500 to-teal-600 rounded-lg shadow p-6 text-white">
            <p className="text-teal-100 text-sm mb-2">Available Balance</p>
            <div className="flex items-baseline justify-between">
              <div>
                <h2 className="text-4xl font-bold">
                  {walletData?.balance ? (Number(walletData.balance.available) / 1e6).toFixed(2) : '0.00'}
                </h2>
                <p className="text-teal-100 text-sm mt-1">USDT</p>
              </div>
              <button
                onClick={handleRefreshDeposits}
                disabled={refreshing}
                className="bg-white bg-opacity-20 hover:bg-opacity-30 disabled:bg-opacity-10 text-white px-4 py-2 rounded-lg text-sm font-medium transition"
              >
                {refreshing ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
          </div>

          {/* Wallet Details */}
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
                <p className="mt-2 text-xs text-gray-500">
                  Send TRON USDT to this address to deposit funds
                </p>
              </div>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
            <h3 className="font-semibold text-blue-900 mb-2">📝 How to Deposit</h3>
            <ol className="text-sm text-blue-800 space-y-2 list-decimal list-inside">
              <li>Copy the deposit address above</li>
              <li>Send TRON USDT (TRC20) to this address</li>
              <li>Monitor deposits (cron runs every 30 minutes)</li>
              <li>Your balance will update automatically</li>
            </ol>
          </div>

          {/* Transaction History */}
          <div className="bg-white rounded-lg shadow p-6 border border-gray-200">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-semibold">Transaction History</h2>
              <button
                onClick={handleRefreshDeposits}
                disabled={refreshing}
                className="text-teal-600 hover:text-teal-700 disabled:text-gray-400 text-sm font-medium transition"
              >
                {refreshing ? 'Loading...' : 'Reload'}
              </button>
            </div>

            {!walletData?.deposits || walletData.deposits.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-gray-600 mb-4">No transactions yet</p>
                <p className="text-gray-500 text-sm">
                  Deposits will appear here once you send TRON USDT to your deposit address
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-200">
                    <tr className="text-gray-600">
                      <th className="text-left py-2 px-3 font-medium">Date</th>
                      <th className="text-left py-2 px-3 font-medium">Amount</th>
                      <th className="text-left py-2 px-3 font-medium">Status</th>
                      <th className="text-left py-2 px-3 font-medium">TX Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {walletData.deposits.map((deposit: any) => (
                      <tr key={deposit.id} className="border-b border-gray-100 hover:bg-gray-50">
                        <td className="py-3 px-3 text-gray-600">
                          {new Date(deposit.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-3 font-mono font-semibold text-teal-600">
                          {(Number(deposit.amount) / 1e6).toFixed(2)} USDT
                        </td>
                        <td className="py-3 px-3">
                          <span className="bg-green-100 text-green-800 px-2 py-1 rounded text-xs font-medium">
                            {deposit.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-gray-500 truncate">
                          {deposit.txHash}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
