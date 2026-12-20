import { PublicKey } from '@solana/web3.js';
import { evmRpc as rpc, withFailover, type Provider } from './providers';
import { orbitNetwork, tokenAt } from './registry';
import type { Incoming } from './tron';

/**
 * Reading Solana. What somebody received is taken from the balances the
 * network recorded before and after the transaction, not from its
 * instructions: there are many ways to move money, and only one result.
 */

const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ASSOCIATED_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

/** The account that holds one token for a wallet. Wallets and exchanges all send there. */
export function tokenAccount(owner: string, mint: string): string {
  return PublicKey.findProgramAddressSync(
    [new PublicKey(owner).toBuffer(), TOKEN_PROGRAM.toBuffer(), new PublicKey(mint).toBuffer()],
    ASSOCIATED_PROGRAM,
  )[0].toBase58();
}

type TokenBalance = { mint: string; owner?: string; uiTokenAmount: { amount: string } };
type RawTx = {
  slot: number;
  blockTime: number | null;
  transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } };
  meta: { err: unknown; preBalances: number[]; postBalances: number[]; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null;
};
export type SolanaTransfer = { to: string; from: string; coin: string; decimals: number; units: bigint };

/** Pure: who received what. Whoever signed is moving their own money, so is left out. */
export function solanaTransfers(tx: RawTx): SolanaTransfer[] {
  if (!tx.meta || tx.meta.err) return [];
  const keys = tx.transaction.message.accountKeys;
  const signers = new Set(keys.filter((k) => k.signer).map((k) => k.pubkey));
  const from = keys[0]?.pubkey ?? '';
  const out: SolanaTransfer[] = [];
  const { coin, decimals } = orbitNetwork('solana').native;
  keys.forEach((k, i) => {
    const units = BigInt(tx.meta!.postBalances[i] ?? 0) - BigInt(tx.meta!.preBalances[i] ?? 0);
    if (units > 0n && !signers.has(k.pubkey)) out.push({ to: k.pubkey, from, coin, decimals, units });
  });

  const change = new Map<string, { to: string; mint: string; units: bigint }>();
  const add = (list: TokenBalance[] | undefined, sign: bigint) => {
    for (const b of list ?? []) {
      if (!b.owner) continue;
      const id = `${b.owner}:${b.mint}`;
      const row = change.get(id) ?? { to: b.owner, mint: b.mint, units: 0n };
      row.units += sign * BigInt(b.uiTokenAmount.amount);
      change.set(id, row);
    }
  };
  add(tx.meta.postTokenBalances, 1n);
  add(tx.meta.preTokenBalances, -1n);
  for (const { to, mint, units } of change.values()) {
    const token = tokenAt('solana', mint);
    if (token && units > 0n && !signers.has(to)) out.push({ to, from, coin: token.coin, decimals: token.decimals, units });
  }
  return out;
}

/**
 * Newer transaction formats are refused unless asked for. Only balances are
 * read, which every format has, so any version will do.
 */
const ANY_VERSION = 255;

const getTx = (p: Provider, signature: string, commitment: 'confirmed' | 'finalized'): Promise<RawTx | null> =>
  rpc(p, 'getTransaction', [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: ANY_VERSION, commitment }]);

/** One transaction. Only what the network calls final has all its confirmations. */
export async function readSolanaTx(p: Provider, signature: string) {
  const { confirmations: needed } = orbitNetwork('solana');
  let tx = await getTx(p, signature, 'finalized');
  let confirmations = needed;
  if (!tx) {
    tx = await getTx(p, signature, 'confirmed');
    if (!tx) return { found: false, success: false, confirmations: 0, time: null, transfers: [] as SolanaTransfer[] };
    const slot = Number(await rpc(p, 'getSlot', [{ commitment: 'confirmed' }]));
    confirmations = Math.min(needed - 1, Math.max(1, slot - tx.slot + 1)) || 1;
  }
  if (!tx.meta) throw new Error(`${p.id} answered without balances`);
  return { found: true, success: !tx.meta.err, confirmations, time: tx.blockTime, transfers: solanaTransfers(tx) };
}

// The free sources allow few of these reads, and looks overlap. What a
// transaction did never changes, so each is read once per server instance.
const seen = new Map<string, SolanaTransfer[]>();
const REMEMBER = 2_000;
const READS_PER_LOOK = 30;
const MAX_PAGES = 4;

export async function listSolanaIncoming(owner: string, coins: string[], since: Date): Promise<{ items: Incoming[]; reached?: Date }> {
  const net = orbitNetwork('solana');
  const places = [
    ...(coins.includes(net.native.coin) ? [owner] : []),
    ...net.tokens.filter((t) => coins.includes(t.coin)).map((t) => tokenAccount(owner, t.address)),
  ];
  return withFailover('solana', async (p) => {
    const found = new Map<string, Date>();
    for (const place of places) {
      let before: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const rows: { signature: string; err: unknown; blockTime: number | null }[] = await rpc(p, 'getSignaturesForAddress', [
          place,
          { limit: 1_000, commitment: 'confirmed', ...(before ? { before } : {}) },
        ]);
        if (!Array.isArray(rows)) throw new Error(`${p.id} answered without a list`);
        const recent = rows.filter((r) => !r.blockTime || r.blockTime * 1000 >= since.getTime());
        for (const r of recent) if (!r.err) found.set(r.signature, r.blockTime ? new Date(r.blockTime * 1000) : new Date());
        if (recent.length < 1_000) break;
        before = rows[rows.length - 1].signature;
      }
    }

    const items: Incoming[] = [];
    let reads = 0;
    // Oldest first, so a look that stops early can be continued.
    for (const [txid, blockTime] of [...found].sort((a, b) => a[1].getTime() - b[1].getTime())) {
      let transfers = seen.get(txid);
      if (!transfers) {
        if (reads >= READS_PER_LOOK) return { items, reached: blockTime };
        reads += 1;
        const tx = await getTx(p, txid, 'confirmed');
        // Listed but not readable yet: this node is behind itself. The next look comes back to it.
        if (!tx?.meta) return { items, reached: blockTime };
        transfers = solanaTransfers(tx);
        if (seen.size >= REMEMBER) seen.delete(seen.keys().next().value!);
        seen.set(txid, transfers);
      }
      for (const t of transfers) if (t.to === owner && coins.includes(t.coin)) items.push({ ...t, txid, blockTime });
    }
    return { items };
  });
}
