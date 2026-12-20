import type { ChainId } from '../chain/networks';
import { evmRpc, providersFor, request, withFailover, type Provider } from './providers';
import { orbitNetwork, tokenAt } from './registry';
import { listSolanaIncoming } from './solana';
import { listTronIncoming, type Incoming } from './tron';

/**
 * What arrived at one address since a moment, on any watched network. Every
 * network answers in the same shape, so the engine does not know the chains.
 */

const MINUTE = 60_000;

export type Watched = {
  /** A network name chainOf() understands, for the verifier. */
  label: string;
  /** Read again this far behind the last look: blocks arrive late or get replaced. */
  overlapMs: number;
  /** A block's clock can say a payment came before it did, by this much. */
  skewMs: number;
  /** Shortest pause between two looks while a payment is expected. */
  gapMs: number;
};

/**
 * The networks that can be watched. On Ethereum-type networks only USDT and
 * USDC: no free source lists plain ETH, BNB or POL payments by address, so
 * those still need the transaction ID.
 */
export const WATCHED: Record<ChainId, Watched> = {
  tron: { label: 'TRC20', overlapMs: 10 * MINUTE, skewMs: MINUTE, gapMs: 15_000 },
  btc: { label: 'Bitcoin', overlapMs: 180 * MINUTE, skewMs: 120 * MINUTE, gapMs: 45_000 },
  ltc: { label: 'Litecoin', overlapMs: 180 * MINUTE, skewMs: 120 * MINUTE, gapMs: 45_000 },
  eth: { label: 'ERC20', overlapMs: 5 * MINUTE, skewMs: MINUTE, gapMs: 15_000 },
  bsc: { label: 'BEP20', overlapMs: 3 * MINUTE, skewMs: MINUTE, gapMs: 15_000 },
  polygon: { label: 'Polygon', overlapMs: 3 * MINUTE, skewMs: MINUTE, gapMs: 15_000 },
  solana: { label: 'Solana', overlapMs: 3 * MINUTE, skewMs: MINUTE, gapMs: 15_000 },
};

export function watchesCoin(network: ChainId, coin: string): boolean {
  const net = orbitNetwork(network);
  return net.tokens.some((t) => t.coin === coin) || (net.family !== 'evm' && net.native.coin === coin);
}

/** `reached` is set when there was more than one call may read: go on from there. */
export type Scan = { items: Incoming[]; reached?: Date };

export async function listIncoming(network: ChainId, address: string, coins: string[], since: Date): Promise<Scan> {
  const family = orbitNetwork(network).family;
  if (family === 'utxo') return listUtxo(network as 'btc' | 'ltc', address, since);
  if (family === 'evm') return listEvm(network as 'eth' | 'bsc' | 'polygon', address, coins, since);
  if (family === 'solana') return listSolanaIncoming(address, coins, since);
  const out: Scan = { items: [] };
  for (const coin of coins) {
    const { items, complete } = await listTronIncoming(address, coin, since);
    out.items.push(...items);
    const last = items[items.length - 1]?.blockTime;
    if (!complete && last && (!out.reached || last < out.reached)) out.reached = last;
  }
  return out;
}

// ---------------------------------------------------------------- Bitcoin and Litecoin

type UtxoTx = {
  txid: string;
  status: { confirmed: boolean; block_time?: number };
  vin: { prevout?: { scriptpubkey_address?: string } | null }[];
  vout: { scriptpubkey_address?: string; value: number }[];
};

const MAX_PAGES = 8;

async function listUtxo(network: 'btc' | 'ltc', address: string, since: Date): Promise<Scan> {
  const coin = orbitNetwork(network).native.coin;
  return withFailover(network, async (p) => {
    const items: Incoming[] = [];
    let after = '';
    // Newest first, and payments not yet in a block before everything else.
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res = await request(`${p.url}/address/${address}/txs${after ? `/chain/${after}` : ''}`);
      if (!res.ok) throw new Error(`${p.id} answered HTTP ${res.status}`);
      const txs = (await res.json()) as UtxoTx[];
      if (!Array.isArray(txs)) throw new Error(`${p.id} answered without a list`);
      for (const tx of txs) {
        const time = tx.status.block_time ? new Date(tx.status.block_time * 1000) : null;
        if (time && time < since) return { items };
        // The merchant's own spending sends change back to the same address.
        if (tx.vin.some((v) => v.prevout?.scriptpubkey_address === address)) continue;
        const units = tx.vout.filter((v) => v.scriptpubkey_address === address).reduce((sum, v) => sum + BigInt(v.value), 0n);
        if (units > 0n) {
          items.push({
            txid: tx.txid, from: tx.vin[0]?.prevout?.scriptpubkey_address ?? '', to: address, coin, decimals: 8, units,
            blockTime: time ?? new Date(),
          });
        }
      }
      const last = txs[txs.length - 1];
      if (!last || !last.status.confirmed || last.txid === after) return { items };
      after = last.txid;
    }
    // Hundreds of payments in hours: the older ones were read by earlier looks.
    return { items };
  });
}

// ---------------------------------------------------------------- USDT and USDC on Ethereum, BNB Chain, Polygon

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const hex = (n: number) => `0x${n.toString(16)}`;
const topic = (address: string) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;

/** Usual seconds per block: a first guess only, corrected by the chain's own clock. */
const BLOCK_SECONDS = { eth: 12, bsc: 0.45, polygon: 1.5 } as const;
const MAX_CALLS = 15;

/** Free limits per request, seen on 2026-12-20. BNB's own node refuses this question altogether. */
const LOG_RANGE: Record<string, number> = {
  'eth:ethereum-rpc.publicnode.com': 500,
  'bsc:bsc-rpc.publicnode.com': 5_000,
  'polygon:polygon-bor-rpc.publicnode.com': 5_000,
  'eth:eth.drpc.org': 100,
  'polygon:polygon.drpc.org': 100,
  'bsc:bsc-dataseed.bnbchain.org': 0,
};
const rangeOf = (p: Provider) => LOG_RANGE[p.id] ?? 1_000;

async function header(p: Provider, block: number | 'latest'): Promise<{ number: number; time: number }> {
  const b = await evmRpc(p, 'eth_getBlockByNumber', [block === 'latest' ? block : hex(block), false]);
  const number = Number(b?.number);
  const time = Number(b?.timestamp);
  if (!Number.isSafeInteger(number) || !Number.isSafeInteger(time) || !time) throw new Error(`${p.id} answered without a block`);
  return { number, time };
}

async function listEvm(network: 'eth' | 'bsc' | 'polygon', address: string, coins: string[], since: Date): Promise<Scan> {
  const contracts = orbitNetwork(network).tokens.filter((t) => coins.includes(t.coin)).map((t) => t.address);
  if (!contracts.length) return { items: [] };
  return withFailover(
    network,
    async (p) => {
      const head = await header(p, 'latest');
      const target = Math.floor(since.getTime() / 1000);

      // The block that was current at `since`: guess, look at its clock, correct.
      let from = head.number;
      let at = head.time;
      for (let i = 0; i < 6 && at > target; i += 1) {
        const back = Math.ceil(((at - target) / BLOCK_SECONDS[network]) * 1.05) + 1;
        from = Math.max(1, from - back);
        at = (await header(p, from)).time;
      }
      if (at > target) throw new Error(`${p.id}: no starting block found`);

      const items: Incoming[] = [];
      const times = new Map<number, number>([[head.number, head.time]]);
      const step = rangeOf(p);
      let to = from - 1;
      for (let call = 0; call < MAX_CALLS && to < head.number; call += 1) {
        const start = to + 1;
        to = Math.min(head.number, start + step - 1);
        const logs = await evmRpc(p, 'eth_getLogs', [{ address: contracts, topics: [TRANSFER, null, [topic(address)]], fromBlock: hex(start), toBlock: hex(to) }]);
        if (!Array.isArray(logs)) throw new Error(`${p.id} answered without a list`);
        for (const log of logs) {
          const token = tokenAt(network, String(log.address));
          // Checked again here: the filter in the request is not proof.
          if (!token || log.removed || log.topics?.length !== 3 || log.topics[0] !== TRANSFER || log.topics[2].toLowerCase() !== topic(address)) continue;
          const units = BigInt(log.data);
          if (units <= 0n) continue;
          const block = Number(log.blockNumber);
          if (!times.has(block)) times.set(block, (await header(p, block)).time);
          items.push({
            txid: String(log.transactionHash).replace(/^0x/, '').toLowerCase(),
            from: `0x${String(log.topics[1]).slice(-40)}`, to: address, coin: token.coin, decimals: token.decimals, units,
            blockTime: new Date(times.get(block)! * 1000),
          });
        }
      }
      return to < head.number ? { items, reached: new Date((await header(p, to)).time * 1000) } : { items };
    },
    undefined,
    providersFor(network).filter((p) => rangeOf(p) > 0),
  );
}
