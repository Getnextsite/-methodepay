/**
 * Compare the ORBIT registry with the blockchains themselves: every source's
 * chain id, and every token's symbol and decimals. Read-only, public nodes,
 * no database. Run it after any change to src/lib/orbit/registry.ts.
 *
 *   npm run orbit:check
 */
import { ORBIT_NETWORKS } from '../src/lib/orbit/registry';
import { blockHeight, evmRpc, postJson, providersFor } from '../src/lib/orbit/providers';

let failed = 0;
const report = (ok: boolean, text: string) => {
  if (!ok) failed += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${text}`);
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i += 1) {
    try {
      return await work();
    } catch (e) {
      if (i >= 3) throw e;
      await pause(1500);
    }
  }
}
const text = (hex: string) => Buffer.from(hex.replace(/^0x/, ''), 'hex').toString('latin1').replace(/[^\x20-\x7e]/g, '').trim();

async function main() {
  for (const n of ORBIT_NETWORKS) {
    console.log(n.name);
    if (n.id === 'solana') {
      const nodes = providersFor('solana');
      for (const p of nodes) {
        const height = await retry(() => blockHeight('solana', p)).catch(() => null);
        report(height !== null, `${p.id} at slot ${height}`);
      }
      for (const t of n.tokens) {
        const p = nodes[0];
        const info = await retry(() => evmRpc(p, 'getAccountInfo', [t.address, { encoding: 'jsonParsed' }]));
        const parsed = info?.value?.data?.parsed;
        report(parsed?.type === 'mint' && parsed.info.decimals === t.decimals, `${t.coin} mint, ${parsed?.info?.decimals} decimals`);
      }
      continue;
    }
    const id = n.id;
    const sources = providersFor(id);
    for (const p of sources) {
      try {
        const height = await retry(() => blockHeight(id, p));
        const chainId = n.family === 'evm' ? Number(await retry(() => evmRpc(p, 'eth_chainId', []))) : null;
        report(chainId === n.chainId, `${p.id} at block ${height}${chainId ? `, chain ${chainId}` : ''}`);
      } catch (e) {
        report(false, `${p.id}: ${e instanceof Error ? e.message : e}`);
      }
    }
    for (const t of n.tokens) {
      let symbol: string;
      let decimals: number;
      if (n.family === 'evm') {
        const call = (data: string) => retry(() => evmRpc(sources[0], 'eth_call', [{ to: t.address, data }, 'latest']));
        symbol = text(await call('0x95d89b41'));
        decimals = Number(await call('0x313ce567'));
      } else {
        const call = async (f: string): Promise<string> => {
          await pause(900);
          const r = await retry(() =>
            postJson(sources[0], '/wallet/triggerconstantcontract', { owner_address: t.address, contract_address: t.address, function_selector: f, visible: true }),
          );
          return r.constant_result?.[0] ?? '';
        };
        symbol = text(await call('symbol()'));
        decimals = parseInt(await call('decimals()'), 16);
      }
      report(symbol.includes(t.coin) && decimals === t.decimals, `${t.address} is ${symbol}, ${decimals} decimals`);
    }
  }
  console.log(failed ? `\n${failed} failed` : '\nregistry matches the chains');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
