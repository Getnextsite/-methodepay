'use client';

import { useState } from 'react';
import { getMerchantWallets, addNetworkToWallet } from './multi-actions';

export default function MultiWalletDashboard({ merchantId }: { merchantId: string }) {
  const [wallets, setWallets] = useState<any[]>([]);
  const [selectedNetwork, setSelectedNetwork] = useState('ethereum');
  const [selectedAsset, setSelectedAsset] = useState('usdc');
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const networks = [
    { name: 'ethereum', display: 'Ethereum', icon: '⟠' },
    { name: 'polygon', display: 'Polygon', icon: '◈' },
    { name: 'bitcoin', display: 'Bitcoin', icon: '₿' },
    { name: 'solana', display: 'Solana', icon: '◎' },
    { name: 'base', display: 'Base', icon: '⬜' },
    { name: 'arbitrum', display: 'Arbitrum', icon: '⧉' },
    { name: 'tron', display: 'TRON', icon: '🌐' },
  ];

  const assets = {
    ethereum: ['ETH', 'USDT', 'USDC', 'DAI'],
    polygon: ['MATIC', 'USDT', 'USDC', 'DAI'],
    bitcoin: ['BTC'],
    solana: ['SOL', 'USDT', 'USDC'],
    base: ['ETH', 'USDC'],
    arbitrum: ['ETH', 'USDT', 'USDC', 'ARB'],
    tron: ['USDT', 'USDC'],
  };

  const handleAddNetwork = async () => {
    if (!address.trim()) {
      setError('Please enter a wallet address');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const result = await addNetworkToWallet(selectedNetwork, selectedAsset, address);
      if (result.error) {
        setError(result.error);
      } else {
        setAddress('');
        // Reload wallets
        const updated = await getMerchantWallets();
        setWallets(updated.wallets || []);
      }
    } catch (err) {
      setError('Failed to add network');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="bg-gradient-to-r from-purple-900 to-blue-900 rounded-lg p-6 text-white">
        <h2 className="text-2xl font-bold mb-2">Multi-Network Wallet</h2>
        <p className="text-purple-200">Receive crypto on 7+ blockchain networks</p>
      </div>

      {/* Add Network Section */}
      <div className="bg-white rounded-lg border border-gray-200 p-6">
        <h3 className="text-lg font-semibold mb-4">Add a New Network</h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Network
            </label>
            <select
              value={selectedNetwork}
              onChange={(e) => setSelectedNetwork(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            >
              {networks.map((n) => (
                <option key={n.name} value={n.name}>
                  {n.icon} {n.display}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Asset
            </label>
            <select
              value={selectedAsset}
              onChange={(e) => setSelectedAsset(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            >
              {(assets[selectedNetwork as keyof typeof assets] || []).map((asset) => (
                <option key={asset} value={asset.toLowerCase()}>
                  {asset}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Your Wallet Address
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder={`Enter your ${selectedNetwork} wallet address...`}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {error && <div className="text-red-600 text-sm mb-4">{error}</div>}

        <button
          onClick={handleAddNetwork}
          disabled={loading}
          className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-medium py-2 px-4 rounded-md"
        >
          {loading ? 'Adding...' : 'Add Network'}
        </button>
      </div>

      {/* All Wallets */}
      <div>
        <h3 className="text-lg font-semibold mb-4">Your Wallets</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {wallets.map((wallet) => (
            <div key={wallet.id} className="bg-white rounded-lg border border-gray-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-2xl">
                  {networks.find((n) => n.name === wallet.assetNetwork?.network?.name)?.icon}
                </span>
                <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded">
                  {wallet.status}
                </span>
              </div>

              <h4 className="font-semibold text-gray-900 mb-1">
                {wallet.assetNetwork?.network?.displayName}
              </h4>

              <p className="text-sm text-gray-600 mb-3">
                {wallet.assetNetwork?.asset?.symbol}
              </p>

              <div className="bg-gray-50 rounded p-3 mb-3 text-xs font-mono text-gray-700 break-all">
                {wallet.address}
              </div>

              <div className="flex gap-2">
                <button className="flex-1 text-sm text-blue-600 hover:text-blue-700 py-1">
                  Copy
                </button>
                <button className="flex-1 text-sm text-blue-600 hover:text-blue-700 py-1">
                  QR Code
                </button>
              </div>

              <div className="border-t pt-2 mt-2 text-xs text-gray-600">
                <div>Balance: {wallet.balance || '0'} {wallet.assetNetwork?.asset?.symbol}</div>
                <div>Status: {wallet.status}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Transaction History */}
      <div>
        <h3 className="text-lg font-semibold mb-4">Transaction History</h3>
        <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="px-4 py-2 text-left font-medium text-gray-700">Network</th>
                <th className="px-4 py-2 text-left font-medium text-gray-700">Asset</th>
                <th className="px-4 py-2 text-right font-medium text-gray-700">Amount</th>
                <th className="px-4 py-2 text-left font-medium text-gray-700">Status</th>
                <th className="px-4 py-2 text-left font-medium text-gray-700">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              <tr className="text-gray-700 text-xs">
                <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                  No transactions yet. Send crypto to your address to see deposits here.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
