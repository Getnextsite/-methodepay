import 'server-only';
import { chainOf, cleanTxid, isSolanaSignature, normalizeCoin, tronAddress, type ChainId } from './networks';

import { evmRpc, postJson, request, withFailover, type Provider } from '../orbit/providers';
import { orbitNetwork, tokenAt } from '../orbit/registry';
import { confirmationsNeeded, type FinalityMode } from '../orbit/finality';
import { readSolanaTx } from '../orbit/solana';
import { readTronTx } from '../orbit/tron';
import { fromUnits } from '../orbit/units';

export { chainOf, cleanTxid, normalizeCoin, tronAddress, type ChainId };

/**
 * On-chain payment verification.
 *
 * Given a transaction ID a buyer pasted and the merchant's receive addresses,
 * look the transaction up on a public node or explorer and decide whether it
 * paid this order: right address, right coin, enough of it, recent enough,
 * and with enough confirmations.
 *
 * Networks and token contracts come from orbit/registry.ts, and the nodes
 * that are asked from orbit/providers.ts, which switches to another source
 * when one fails. Prices come from CoinGecko.
 *
 * Tokens are recognised by contract address only. A token that merely calls
 * itself "USDT" is ignored, because anyone can deploy one.
 */


export type ReceiveAddress = { coin: string; network: string; address: string };

export type ChainStatus =
  | 'verified'
  | 'pending'
  | 'underpaid'
  | 'wrong_recipient'
  | 'too_old'
  | 'failed'
  | 'not_found'
  | 'unsupported'
  | 'error';

export type ChainResult = {
  status: ChainStatus;
  message: string;
  chain?: ChainId;
  coin?: string;
  /** Amount of `coin` received by the merchant's address(es). */
  amount?: number;
  /** The same amount in the coin's smallest unit, as text. */
  units?: string;
  /** That amount valued in the order currency, minor units. */
  valueCents?: number;
  confirmations?: number;
  required?: number;
  explorerUrl?: string;
  txid?: string;
};

// ---------------------------------------------------------------- networks

const TRANSFER_TOPIC = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const STABLE = new Set(['USDT', 'USDC']);

const isEvm = (chain: ChainId) => orbitNetwork(chain).family === 'evm';

export function explorerUrl(chain: ChainId, txid: string): string {
  return orbitNetwork(chain).explorerTx + txid;
}

function sameAddress(chain: ChainId, a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = a.trim();
  const y = b.trim();
  if (isEvm(chain)) return x.toLowerCase() === y.toLowerCase();
  // bech32 is case-insensitive; base58 (legacy BTC/LTC, TRON) is not.
  if (/^(bc1|ltc1|tb1)/i.test(x)) return x.toLowerCase() === y.toLowerCase();
  return x === y;
}

// ---------------------------------------------------------------- fetchers

type Transfer = { to: string; coin: string; amount: number; units: bigint };
type FetchedTx = {
  found: boolean;
  success: boolean;
  confirmations: number;
  /** Seconds since epoch, or null while unconfirmed. */
  time: number | null;
  transfers: Transfer[];
};

const NOT_FOUND: FetchedTx = { found: false, success: false, confirmations: 0, time: null, transfers: [] };

async function fetchUtxo(p: Provider, chain: 'btc' | 'ltc', txid: string): Promise<FetchedTx> {
  const res = await request(`${p.url}/tx/${txid}`);
  if (res.status === 404 || res.status === 400) return NOT_FOUND;
  if (!res.ok) throw new Error(`${p.id} answered HTTP ${res.status}`);
  const tx = (await res.json()) as {
    status: { confirmed: boolean; block_height?: number; block_time?: number };
    vout: { scriptpubkey_address?: string; value: number }[];
  };
  let confirmations = 0;
  if (tx.status.confirmed && tx.status.block_height) {
    const tip = Number(await (await request(`${p.url}/blocks/tip/height`)).text());
    if (!Number.isFinite(tip)) throw new Error(`${p.id} answered without a block height`);
    confirmations = Math.max(1, tip - tx.status.block_height + 1);
  }
  const coin = orbitNetwork(chain).native.coin;
  return {
    found: true,
    success: true,
    confirmations,
    time: tx.status.block_time ?? null,
    transfers: tx.vout
      .filter((v) => v.scriptpubkey_address)
      .map((v) => ({ to: v.scriptpubkey_address!, coin, amount: v.value / 1e8, units: BigInt(v.value) })),
  };
}

function units(raw: string | bigint, decimals: number): number {
  const big = typeof raw === 'bigint' ? raw : BigInt(raw);
  return Number(big) / 10 ** decimals;
}

async function fetchEvm(p: Provider, chain: 'eth' | 'bsc' | 'polygon', hash: string): Promise<FetchedTx> {
  const tx = await evmRpc(p, 'eth_getTransactionByHash', [hash]);
  if (!tx) return NOT_FOUND;
  const receipt = await evmRpc(p, 'eth_getTransactionReceipt', [hash]);
  const transfers: Transfer[] = [];

  if (tx.to && tx.value && BigInt(tx.value) > 0n) {
    transfers.push({ to: tx.to, coin: orbitNetwork(chain).native.coin, amount: units(tx.value, 18), units: BigInt(tx.value) });
  }
  for (const log of receipt?.logs ?? []) {
    const token = tokenAt(chain, String(log.address));
    if (!token || !log.topics || log.topics.length < 3) continue;
    if (String(log.topics[0]).toLowerCase().replace(/^0x/, '') !== TRANSFER_TOPIC) continue;
    transfers.push({
      to: '0x' + String(log.topics[2]).slice(-40),
      coin: token.coin,
      amount: units(log.data, token.decimals),
      units: BigInt(log.data),
    });
  }

  if (!receipt || !receipt.blockNumber) {
    return { found: true, success: true, confirmations: 0, time: null, transfers };
  }
  const head = Number(BigInt(await evmRpc(p, 'eth_blockNumber', [])));
  const blockNo = Number(BigInt(receipt.blockNumber));
  const block = await evmRpc(p, 'eth_getBlockByNumber', [receipt.blockNumber, false]);
  return {
    found: true,
    success: receipt.status === '0x1',
    confirmations: Math.max(1, head - blockNo + 1),
    time: block?.timestamp ? Number(BigInt(block.timestamp)) : null,
    transfers,
  };
}

async function fetchTron(p: Provider, txid: string): Promise<FetchedTx> {
  const tx = await readTronTx(p, txid);
  return { ...tx, transfers: tx.transfers.map((t) => ({ to: t.to, coin: t.coin, amount: Number(fromUnits(t.units, t.decimals)), units: t.units })) };
}

async function fetchSolana(p: Provider, txid: string): Promise<FetchedTx> {
  const tx = await readSolanaTx(p, txid);
  return { ...tx, transfers: tx.transfers.map((t) => ({ to: t.to, coin: t.coin, amount: Number(fromUnits(t.units, t.decimals)), units: t.units })) };
}

/** Everything about one transaction comes from one source, so its parts agree. */
async function fetchTx(chain: ChainId, txid: string): Promise<FetchedTx> {
  return withFailover(
    chain,
    (p) => {
      switch (chain) {
        case 'btc':
        case 'ltc':
          return fetchUtxo(p, chain, txid);
        case 'eth':
        case 'bsc':
        case 'polygon':
          return fetchEvm(p, chain, '0x' + txid);
        case 'tron':
          return fetchTron(p, txid);
        case 'solana':
          return fetchSolana(p, txid);
      }
    },
    (tx) => !tx.found,
  );
}

// ---------------------------------------------------------------- prices

const GECKO: Record<string, string> = {
  BTC: 'bitcoin',
  LTC: 'litecoin',
  ETH: 'ethereum',
  BNB: 'binancecoin',
  POL: 'polygon-ecosystem-token',
  TRX: 'tron',
  SOL: 'solana',
  USDT: 'tether',
  USDC: 'usd-coin',
};

/** Price of one `coin` in `currency`, or null if it cannot be priced right now. */
export async function priceIn(coin: string, currency: string): Promise<number | null> {
  const cur = currency.trim().toLowerCase();
  if (STABLE.has(coin) && cur === 'usd') return 1;
  const id = GECKO[coin];
  if (!id) return null;
  try {
    const res = await request(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=${cur}`);
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, Record<string, number>>;
    const price = json[id]?.[cur];
    return typeof price === 'number' && price > 0 ? price : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the decision

/** Share of the order total that must arrive. Volatile coins get more room. */
export function tolerance(coin: string): number {
  return STABLE.has(coin) ? 0.98 : 0.95;
}

/** Minor units for an amount in a given currency (most fiat: 2 decimals). */
function toMinor(amount: number, currency: string): number {
  const zeroDecimal = new Set(['JPY', 'KRW', 'VND', 'CLP', 'XOF', 'XAF', 'UGX', 'RWF']);
  return Math.round(amount * (zeroDecimal.has(currency.toUpperCase()) ? 1 : 100));
}

/** What an order is worth in US dollars, or null when no price is to be had. */
async function inUsd(order: { amountCents: number; currency: string }): Promise<number | null> {
  // USDC stands in for the dollar.
  const rate = await priceIn('USDC', order.currency);
  return rate === null ? null : order.amountCents / toMinor(1, order.currency) / rate;
}

export async function verifyPayment(input: {
  txid: string;
  wallets: ReceiveAddress[];
  order: { amountCents: number; currency: string; createdAt: Date };
  /** The exact amount this buyer was quoted, while the quote held. Today's price then does not matter. */
  locked?: { coin: string; units: bigint };
  /** Already matched by its exact amount, so a block's inexact clock does not matter. */
  matched?: boolean;
  /** Whether the order's worth decides how many confirmations are needed. */
  finality?: FinalityMode;
}): Promise<ChainResult> {
  const txid = cleanTxid(input.txid);
  if (!txid) {
    return { status: 'unsupported', message: 'That does not look like a blockchain transaction ID.' };
  }

  // Which chains could this be? Only the ones this store actually receives on.
  const byChain = new Map<ChainId, ReceiveAddress[]>();
  for (const w of input.wallets) {
    const chain = chainOf(w.coin, w.network);
    if (!chain || !w.address.trim()) continue;
    byChain.set(chain, [...(byChain.get(chain) ?? []), w]);
  }
  if (byChain.size === 0) {
    return { status: 'unsupported', message: 'None of this store’s wallets are on a network we can check automatically.' };
  }
  // A 0x-prefixed hash can only be EVM; try those first.
  const evmFirst = /^0x/i.test(input.txid.trim());
  // Solana's IDs look like no other network's, so only it is asked about them.
  const onSolana = isSolanaSignature(txid);
  const chains = [...byChain.keys()]
    .filter((c) => (c === 'solana') === onSolana)
    .sort((a, b) => (evmFirst ? Number(isEvm(b)) - Number(isEvm(a)) : 0));

  let lastError: string | null = null;
  for (const chain of chains) {
    let tx: FetchedTx;
    try {
      tx = await fetchTx(chain, txid);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      continue;
    }
    if (!tx.found) continue;

    const info = orbitNetwork(chain);
    const base = { chain, txid, explorerUrl: explorerUrl(chain, isEvm(chain) ? '0x' + txid : txid) };
    if (!tx.success) {
      return { ...base, status: 'failed', message: `The transaction failed on ${info.name}.` };
    }

    // Payments to this store's addresses, in the coin each address expects.
    const wallets = byChain.get(chain) ?? [];
    const matched = tx.transfers.filter((t) =>
      wallets.some((w) => sameAddress(chain, w.address, t.to) && normalizeCoin(w.coin) === t.coin),
    );
    if (matched.length === 0) {
      return {
        ...base,
        status: 'wrong_recipient',
        message: `The transaction exists on ${info.name} but did not pay this store’s ${info.name} address.`,
      };
    }

    const needed = confirmationsNeeded(chain, input.finality ?? 'fixed', input.finality === 'size' ? await inUsd(input.order) : null);
    const coin = matched[0].coin;
    const amount = matched.filter((t) => t.coin === coin).reduce((sum, t) => sum + t.amount, 0);
    const received = matched.filter((t) => t.coin === coin).reduce((sum, t) => sum + t.units, 0n);
    const result: ChainResult = {
      ...base,
      status: 'verified',
      message: '',
      coin,
      amount,
      units: String(received),
      confirmations: tx.confirmations,
      required: needed,
    };

    // A payment made before the order existed is somebody else's payment.
    if (!input.matched && tx.time && tx.time * 1000 < input.order.createdAt.getTime() - 15 * 60_000) {
      return { ...result, status: 'too_old', message: 'This transaction was made before the order was placed.' };
    }

    let enough: boolean;
    if (input.locked?.coin === coin) {
      enough = received >= input.locked.units;
      if (enough) result.valueCents = input.order.amountCents;
    } else {
      const price = await priceIn(coin, input.order.currency);
      if (price === null) {
        return { ...result, status: 'error', message: `Could not price ${coin} in ${input.order.currency} right now. It will be checked again.` };
      }
      result.valueCents = toMinor(amount * price, input.order.currency);
      enough = result.valueCents >= input.order.amountCents * tolerance(coin);
    }
    if (!enough) {
      return { ...result, status: 'underpaid', message: `Received ${amount} ${coin}, which is less than the order total.` };
    }
    if (tx.confirmations < needed) {
      return {
        ...result,
        status: 'pending',
        message: `Payment found: ${amount} ${coin}. Waiting for confirmations (${tx.confirmations}/${needed}).`,
      };
    }
    return { ...result, message: `Verified on ${info.name}: ${amount} ${coin}, ${tx.confirmations} confirmations.` };
  }

  if (lastError) {
    return { status: 'error', message: 'A blockchain service did not answer. It will be checked again.' };
  }
  return { status: 'not_found', message: 'No transaction with that ID on this store’s networks yet.' };
}
