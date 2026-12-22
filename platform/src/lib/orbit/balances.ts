import { chainOf, normalizeCoin, type ChainId } from '../chain/networks';
import { base58Decode, canonicalAddress } from './address';
import { lockPrice } from './prices';
import { evmRpc, postJson, request, withFailover } from './providers';
import { orbitNetwork } from './registry';
import { toUnits } from './units';

/**
 * What a merchant's own addresses hold right now, added up.
 *
 * Read from the blockchains, never from our records: the money is in the
 * merchant's wallets, and they spend it without telling us. An address that
 * cannot be read is reported as such and never counted as zero.
 */

export type SavedAddress = { coin: string; network: string; address: string; label: string };
export type AddressBalance = {
  chain: ChainId;
  networkName: string;
  coin: string;
  address: string;
  label: string;
  explorer: string;
  decimals: number;
  /** null: no source answered. */
  units: bigint | null;
};
export type CoinBalance = {
  coin: string;
  decimals: number;
  units: bigint;
  price: string | null;
  usdCents: number | null;
  addresses: AddressBalance[];
};
export type Balances = {
  coins: CoinBalance[];
  totalUsdCents: number;
  /** False when something is missing from the total: it is then a minimum. */
  complete: boolean;
  /** Saved on a network that cannot be read here. */
  unsupported: SavedAddress[];
  at: Date;
};

type Read = Omit<AddressBalance, 'units'>;

function explorerFor(chain: ChainId, address: string): string {
  const base = orbitNetwork(chain).explorerTx;
  const to = chain === 'solana' ? '/account/' : '/address/';
  return base.replace(/\/(tx|transaction)\/$/, to) + address;
}

/** Pure: what has to be read. One address saved twice is read, and counted, once. */
export function planBalances(saved: SavedAddress[]): { reads: Read[]; unsupported: SavedAddress[] } {
  const reads = new Map<string, Read>();
  const unsupported: SavedAddress[] = [];
  for (const w of saved) {
    const chain = chainOf(w.coin, w.network);
    const coin = normalizeCoin(w.coin);
    const net = chain ? orbitNetwork(chain) : null;
    const decimals = net && (net.native.coin === coin ? net.native.decimals : net.tokens.find((t) => t.coin === coin)?.decimals);
    if (!chain || !net || decimals == null) {
      unsupported.push(w);
      continue;
    }
    const address = canonicalAddress(w.address);
    const key = `${chain}:${coin}:${address}`;
    if (reads.has(key)) continue;
    reads.set(key, { chain, networkName: net.name, coin, address, label: w.label, explorer: explorerFor(chain, address), decimals });
  }
  return { reads: [...reads.values()], unsupported };
}

/** Pure: what units are worth in US cents, rounded down. */
export function usdCentsOf(units: bigint, decimals: number, price: string): number {
  return Number((units * toUnits(price, 12) * 100n) / 10n ** BigInt(decimals + 12));
}

function whole(value: unknown): bigint {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  throw new Error('Not a balance');
}

/** An empty answer means there was nothing to ask, not that the balance is zero. */
function hexUnits(value: unknown): bigint {
  const hex = typeof value === 'string' ? value.replace(/^0x/, '') : '';
  if (!/^[0-9a-f]{1,64}$/i.test(hex)) throw new Error('Not a balance');
  return BigInt(`0x${hex}`);
}

async function readUnits({ chain, coin, address }: Read): Promise<bigint> {
  const net = orbitNetwork(chain);
  const tokens = net.tokens.filter((t) => t.coin === coin);
  return withFailover(chain, async (p) => {
    if (net.family === 'utxo') {
      const res = await request(`${p.url}/address/${encodeURIComponent(address)}`);
      if (!res.ok) throw new Error(`${p.id} answered HTTP ${res.status}`);
      const { chain_stats: s } = await res.json();
      return whole(s?.funded_txo_sum) - whole(s?.spent_txo_sum);
    }

    if (net.family === 'evm') {
      if (!tokens.length) return hexUnits(await evmRpc(p, 'eth_getBalance', [address, 'latest']));
      const data = `0x70a08231${address.replace(/^0x/i, '').toLowerCase().padStart(64, '0')}`;
      let sum = 0n;
      for (const t of tokens) sum += hexUnits(await evmRpc(p, 'eth_call', [{ to: t.address, data }, 'latest']));
      return sum;
    }

    if (net.family === 'tron') {
      if (!tokens.length) {
        const account = await postJson(p, '/wallet/getaccount', { address, visible: true });
        if (account?.Error) throw new Error(`${p.id}: refused`);
        // An address that never received anything has no account yet, and an empty one leaves the field out.
        return whole(account?.balance ?? 0);
      }
      const raw = base58Decode(address);
      if (!raw || raw.length !== 25) throw new Error('Not a TRON address');
      let sum = 0n;
      for (const t of tokens) {
        const res = await postJson(p, '/wallet/triggerconstantcontract', {
          owner_address: address,
          contract_address: t.address,
          function_selector: 'balanceOf(address)',
          parameter: raw.subarray(1, 21).toString('hex').padStart(64, '0'),
          visible: true,
        });
        sum += hexUnits(res?.constant_result?.[0]);
      }
      return sum;
    }

    if (!tokens.length) return whole((await evmRpc(p, 'getBalance', [address]))?.value);
    let sum = 0n;
    for (const t of tokens) {
      const res = await evmRpc(p, 'getTokenAccountsByOwner', [address, { mint: t.address }, { encoding: 'jsonParsed' }]);
      if (!Array.isArray(res?.value)) throw new Error('Not a balance');
      for (const a of res.value) sum += whole(a?.account?.data?.parsed?.info?.tokenAmount?.amount);
    }
    return sum;
  });
}

const FRESH_MS = 60_000;
/** The page answers after this long with what it has. */
const PATIENCE_MS = 15_000;
/** Reads at once per network: the free sources turn away more. */
const LANES = 3;
const cache = new Map<string, { at: number; units: bigint }>();
const keyOf = (r: Read) => `${r.chain}:${r.coin}:${r.address}`;

export function forgetBalances(): void {
  cache.clear();
}

async function readAll(reads: Read[], patienceMs: number): Promise<void> {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at >= FRESH_MS) cache.delete(k);

  const byChain = new Map<ChainId, Read[]>();
  for (const r of reads) if (!cache.has(keyOf(r))) byChain.set(r.chain, [...(byChain.get(r.chain) ?? []), r]);
  let stop = false;
  const lane = async (queue: Read[]) => {
    for (let r = queue.shift(); r && !stop; r = queue.shift()) {
      const units = await readUnits(r).catch(() => null);
      if (units !== null) cache.set(keyOf(r), { at: Date.now(), units });
    }
  };
  const work = Promise.all([...byChain.values()].flatMap((queue) => Array.from({ length: LANES }, () => lane(queue))));
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise((r) => (timer = setTimeout(r, patienceMs)))]);
  clearTimeout(timer);
  stop = true;
}

export async function readBalances(saved: SavedAddress[], patienceMs = PATIENCE_MS): Promise<Balances> {
  const { reads, unsupported } = planBalances(saved);
  const symbols = [...new Set(reads.map((r) => r.coin))];
  const [prices] = await Promise.all([
    Promise.all(symbols.map((c) => lockPrice(c, 'USD').catch(() => null))),
    readAll(reads, patienceMs),
  ]);

  const coins = symbols.map((coin, i): CoinBalance => {
    const addresses = reads.filter((r) => r.coin === coin).map((r) => ({ ...r, units: cache.get(keyOf(r))?.units ?? null }));
    // USDT has 18 decimals on BNB Chain and 6 elsewhere: bring them to one scale before adding.
    const decimals = Math.max(...addresses.map((a) => a.decimals));
    const units = addresses.reduce((sum, a) => sum + (a.units ?? 0n) * 10n ** BigInt(decimals - a.decimals), 0n);
    const price = prices[i]?.price ?? null;
    return { coin, decimals, units, price, usdCents: price ? usdCentsOf(units, decimals, price) : null, addresses };
  });
  coins.sort((a, b) => (b.usdCents ?? -1) - (a.usdCents ?? -1) || a.coin.localeCompare(b.coin));
  return {
    coins,
    totalUsdCents: coins.reduce((sum, c) => sum + (c.usdCents ?? 0), 0),
    complete: !unsupported.length && coins.every((c) => (c.usdCents !== null || c.units === 0n) && c.addresses.every((a) => a.units !== null)),
    unsupported,
    at: new Date(),
  };
}
