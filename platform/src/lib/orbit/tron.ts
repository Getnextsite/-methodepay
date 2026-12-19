import { tronAddress } from '../chain/networks';
import { postJson, providersFor, request, withFailover, type Provider } from './providers';
import { orbitNetwork, tokenAt } from './registry';

/** Reading TRON. Amounts are whole units; tokens are known by contract only. */

const TRANSFER_TOPIC = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export type TronTransfer = { to: string; coin: string; decimals: number; units: bigint };
export type TronTx = { found: boolean; success: boolean; confirmations: number; time: number | null; transfers: TronTransfer[] };

export async function readTronTx(p: Provider, txid: string): Promise<TronTx> {
  const tx = await postJson(p, '/wallet/gettransactionbyid', { value: txid });
  if (!tx?.txID) return { found: false, success: false, confirmations: 0, time: null, transfers: [] };
  const info = await postJson(p, '/wallet/gettransactioninfobyid', { value: txid });

  const transfers: TronTransfer[] = [];
  const contract = tx.raw_data?.contract?.[0];
  const plain = contract?.type === 'TransferContract';
  if (plain) {
    const v = contract.parameter?.value ?? {};
    transfers.push({ to: tronAddress(String(v.to_address ?? '')), coin: 'TRX', decimals: 6, units: BigInt(v.amount ?? 0) });
  }
  for (const log of info?.log ?? []) {
    const token = tokenAt('tron', tronAddress(String(log.address ?? '')));
    if (!token || !log.topics || log.topics.length < 3) continue;
    if (String(log.topics[0]).toLowerCase() !== TRANSFER_TOPIC) continue;
    transfers.push({
      to: tronAddress(String(log.topics[2]).slice(-40)),
      coin: token.coin,
      decimals: token.decimals,
      units: BigInt(`0x${log.data || '0'}`),
    });
  }
  const success = plain ? tx.ret?.[0]?.contractRet === 'SUCCESS' : info?.receipt?.result === 'SUCCESS';
  if (!info?.blockNumber) return { found: true, success, confirmations: 0, time: null, transfers };
  const now = await postJson(p, '/wallet/getnowblock', {});
  const head = Number(now?.block_header?.raw_data?.number ?? info.blockNumber);
  return {
    found: true,
    success,
    confirmations: Math.max(1, head - Number(info.blockNumber) + 1),
    time: info.blockTimeStamp ? Math.floor(Number(info.blockTimeStamp) / 1000) : null,
    transfers,
  };
}

export type Incoming = { txid: string; from: string; to: string; coin: string; decimals: number; units: bigint; blockTime: Date };

const PAGE = 200;
const MAX_PAGES = 5;

/**
 * Transfers of one coin to one address since a moment, oldest first.
 * `complete` is false when there was more to read than one call allows.
 * Only TronGrid keeps history by address, so this has no second source; a
 * buyer can still paste the transaction ID while it is down.
 */
export async function listTronIncoming(address: string, coin: string, since: Date): Promise<{ items: Incoming[]; complete: boolean }> {
  const net = orbitNetwork('tron');
  const token = net.tokens.find((t) => t.coin === coin);
  if (!token && coin !== net.native.coin) throw new Error(`${coin} is not known on TRON`);
  return withFailover(
    'tron',
    async (p) => {
      const items: Incoming[] = [];
      let fingerprint = '';
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const q = new URLSearchParams({
          only_to: 'true',
          limit: String(PAGE),
          order_by: 'block_timestamp,asc',
          min_timestamp: String(since.getTime()),
          ...(token ? { contract_address: token.address } : {}),
          ...(fingerprint ? { fingerprint } : {}),
        });
        const res = await request(`${p.url}/v1/accounts/${address}/transactions${token ? '/trc20' : ''}?${q}`, { headers: p.headers });
        if (!res.ok) throw new Error(`${p.id} answered HTTP ${res.status}`);
        const body = await res.json();
        if (!Array.isArray(body.data)) throw new Error(`${p.id} answered without a list`);
        for (const row of body.data) {
          const item = token ? tokenRow(row, address, token) : nativeRow(row, address);
          if (item) items.push(item);
        }
        fingerprint = body.meta?.fingerprint ?? '';
        if (!fingerprint || body.data.length < PAGE) return { items, complete: true };
      }
      return { items, complete: false };
    },
    undefined,
    providersFor('tron').filter((p) => p.id.endsWith('.trongrid.io')),
  );
}

function tokenRow(r: any, address: string, token: { coin: string; address: string; decimals: number }): Incoming | null {
  // Checked again here: the filter in the request is not proof.
  if (r.type !== 'Transfer' || r.to !== address || r.token_info?.address !== token.address || !/^\d+$/.test(String(r.value))) return null;
  return {
    txid: r.transaction_id, from: r.from, to: r.to, coin: token.coin, decimals: token.decimals,
    units: BigInt(r.value), blockTime: new Date(r.block_timestamp),
  };
}

function nativeRow(r: any, address: string): Incoming | null {
  const c = r.raw_data?.contract?.[0];
  const v = c?.parameter?.value;
  if (c?.type !== 'TransferContract' || r.ret?.[0]?.contractRet !== 'SUCCESS' || !v?.amount) return null;
  const to = tronAddress(String(v.to_address));
  if (to !== address) return null;
  return {
    txid: r.txID, from: tronAddress(String(v.owner_address)), to, coin: 'TRX', decimals: 6,
    units: BigInt(v.amount), blockTime: new Date(r.block_timestamp),
  };
}
