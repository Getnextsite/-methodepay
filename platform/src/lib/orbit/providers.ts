import type { ChainId } from '../chain/networks';

/**
 * Where each blockchain is read from, best first, with failover.
 *
 * Every built-in source is public and needs no key. A paid endpoint goes in
 * ORBIT_RPC_<NETWORK> (comma-separated https URLs) and is then tried first.
 * Those URLs often contain a key, so only host names ever leave this file.
 */

export type Provider = { id: string; url: string; headers?: Record<string, string> };

const BUILT_IN: Record<ChainId, string[]> = {
  btc: ['https://mempool.space/api', 'https://blockstream.info/api'],
  // No second keyless source is known for Litecoin.
  ltc: ['https://litecoinspace.org/api'],
  eth: ['https://ethereum-rpc.publicnode.com', 'https://gateway.tenderly.co/public/mainnet', 'https://eth.drpc.org', 'https://cloudflare-eth.com'],
  bsc: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org'],
  polygon: ['https://polygon-bor-rpc.publicnode.com', 'https://gateway.tenderly.co/public/polygon', 'https://polygon.drpc.org'],
  tron: ['https://api.trongrid.io', 'https://tron-rpc.publicnode.com'],
  // The first remembers about a day and a half, the second everything, with a tighter limit.
  solana: ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'],
};

export function providersFor(chain: ChainId, env: Record<string, string | undefined> = process.env): Provider[] {
  const extra = (env[`ORBIT_RPC_${chain.toUpperCase()}`] ?? '')
    .split(',')
    .map((u) => u.trim().replace(/\/$/, ''))
    .filter((u) => /^https:\/\/[^/\s]+/.test(u));
  return [...new Set([...extra, ...BUILT_IN[chain]])].map((url) => {
    const host = new URL(url).host;
    const key = host === 'api.trongrid.io' ? env.TRONGRID_API_KEY : undefined;
    return { id: `${chain}:${host}`, url, ...(key ? { headers: { 'TRON-PRO-API-KEY': key } } : {}) };
  });
}

// Remembered per server instance: a source that just failed goes to the back
// of the queue for a while, but is still used if every other one fails too.
const REST_MS = 60_000;
const restingUntil = new Map<string, number>();

export function forgetProviderHealth(): void {
  restingUntil.clear();
}

/**
 * Run a read against each source until one gives a usable answer.
 *
 * `askAnother` marks an answer worth a second opinion, such as "no such
 * transaction", which a node that is a little behind says about a real one.
 * The last such answer is returned when nobody knows better. Throws only when
 * no source answered at all.
 */
export async function withFailover<T>(
  chain: ChainId,
  run: (provider: Provider) => Promise<T>,
  askAnother: (result: T) => boolean = () => false,
  all: Provider[] = providersFor(chain),
): Promise<T> {
  const now = Date.now();
  const rested = (p: Provider) => (restingUntil.get(p.id) ?? 0) <= now;
  const queue = [...all.filter(rested), ...all.filter((p) => !rested(p))];
  let fallback: { result: T } | null = null;
  let lastError: unknown = null;
  for (const provider of queue) {
    try {
      const result = await run(provider);
      restingUntil.delete(provider.id);
      if (!askAnother(result)) return result;
      fallback ??= { result };
    } catch (error) {
      restingUntil.set(provider.id, Date.now() + REST_MS);
      lastError = error;
    }
  }
  if (fallback) return fallback.result;
  throw lastError instanceof Error ? lastError : new Error(`No ${chain} source answered`);
}

const TIMEOUT_MS = 8_000;

export async function request(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, { ...init, cache: 'no-store', signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });
}

export async function postJson(p: Provider, path: string, body: unknown): Promise<any> {
  const res = await request(`${p.url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...p.headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${p.id} answered HTTP ${res.status}`);
  return res.json();
}

export async function evmRpc(p: Provider, method: string, params: unknown[]): Promise<any> {
  const json = (await postJson(p, '', { jsonrpc: '2.0', id: 1, method, params })) as {
    result?: unknown;
    error?: { message?: string };
  };
  if (json.error) throw new Error(`${p.id}: ${json.error.message ?? 'rpc error'}`);
  if (json.result === undefined) throw new Error(`${p.id} answered without a result`);
  return json.result;
}

/** Latest block number one source reports. Throws when it is not usable. */
export async function blockHeight(chain: ChainId, p: Provider): Promise<number> {
  let height: number;
  if (chain === 'btc' || chain === 'ltc') {
    const res = await request(`${p.url}/blocks/tip/height`);
    if (!res.ok) throw new Error(`${p.id} answered HTTP ${res.status}`);
    height = Number(await res.text());
  } else if (chain === 'tron') {
    height = Number((await postJson(p, '/wallet/getnowblock', {}))?.block_header?.raw_data?.number);
  } else if (chain === 'solana') {
    height = Number(await evmRpc(p, 'getSlot', []));
  } else {
    height = Number(await evmRpc(p, 'eth_blockNumber', []));
  }
  if (!Number.isSafeInteger(height) || height <= 0) throw new Error(`${p.id} answered without a block number`);
  return height;
}
