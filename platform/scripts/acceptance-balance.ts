/**
 * Acceptance suite for the wallet balance page.
 *
 *   npm run acceptance:balance
 *
 * Uses the real reading code. The blockchains and price sources are replaced by
 * answers held in this file, so nothing leaves the machine. No database needed.
 */
import { forgetBalances, planBalances, readBalances, usdCentsOf } from '../src/lib/orbit/balances';
import { forgetProviderHealth } from '../src/lib/orbit/providers';
import { fromUnits, showUnits } from '../src/lib/orbit/units';

let passed = 0;
const failed: string[] = [];
function check(id: string, name: string, ok: boolean, detail: unknown = '') {
  if (ok) passed++;
  else failed.push(`${id} ${name}`);
  console.log(ok ? `  ok    ${id}  ${name}` : `  FAIL  ${id}  ${name}  ${JSON.stringify(detail, (_, v) => (typeof v === 'bigint' ? `${v}` : v))}`);
}

const EVM = '0xF977814e90dA44bFA03b6295A0616a897441aceC';
const TRON = 'TNXoiAJ3dct8Fjg4M9fkLFh9S2v9TXc32G';
const SOL = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const BTC = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const PRICES: Record<string, number> = { BTC: 50_000, ETH: 2_000, BNB: 500, POL: 0.5, TRX: 0.25, SOL: 100, USDT: 1, USDC: 1, LTC: 80 };
const NAMES: Record<string, string> = { bitcoin: 'BTC', litecoin: 'LTC', solana: 'SOL', ethereum: 'ETH', binancecoin: 'BNB', 'polygon-ecosystem-token': 'POL', tron: 'TRX', tether: 'USDT', 'usd-coin': 'USDC' };
const down = new Set<string>();
let asked = 0;
let empty = false;
let slow = 0;
const units = (n: number, decimals: number) => (BigInt(Math.round(n * 1e6)) * 10n ** BigInt(decimals)) / 1_000_000n;
const word = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}`;
/** Per contract: what the address holds. */
const TOKENS: Record<string, bigint> = {
  '0xdac17f958d2ee523a2206206994597c13d831ec7': units(100, 6),
  '0x55d398326f99059ff775485246999027b3197955': units(50, 18),
  '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': units(7, 6),
  '0x2791bca1f2de4661ed88a30c99a7a9449aa84174': units(3, 6),
};

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const json = (x: unknown) => Response.json(x);
  if (/coinbase|kraken|coingecko|binance\.com/.test(url.host)) {
    if (down.has('prices')) return new Response('', { status: 503 });
    if (url.host.includes('coingecko')) return json(Object.fromEntries(Object.entries(NAMES).map(([k, c]) => [k, { usd: PRICES[c] }])));
    const coin = (url.searchParams.get('currency') ?? url.searchParams.get('pair') ?? url.searchParams.get('symbol') ?? '').replace(/(USDT|USD)$/, '').replace('XBT', 'BTC');
    const p = String(PRICES[coin] ?? 1);
    if (url.host.includes('coinbase')) return json({ data: { rates: { USD: p } } });
    if (url.host.includes('kraken')) return json({ result: { X: { c: [p] } } });
    return json({ price: p });
  }
  asked += 1;
  if (slow) await new Promise((r) => setTimeout(r, slow));
  if (down.has(url.host) || down.has('all')) return new Response('busy', { status: 503 });
  if (url.host === 'mempool.space') return json({ chain_stats: { funded_txo_sum: 150_000_000, spent_txo_sum: 50_000_000 }, mempool_stats: { funded_txo_sum: 9e9, spent_txo_sum: 0 } });
  const body = JSON.parse(String(init?.body));
  if (url.host === 'api.trongrid.io') {
    if (url.pathname.endsWith('/getaccount')) return json({});
    const right = /^0{24}[0-9a-f]{40}$/.test(body.parameter);
    return json({ constant_result: [right ? word(units(25, 6)).slice(2) : ''] });
  }
  const ok = (result: unknown) => json({ jsonrpc: '2.0', id: 1, result });
  if (body.method === 'getBalance') return ok({ value: 2_000_000_000 });
  if (body.method === 'getTokenAccountsByOwner') {
    const account = (amount: string) => ({ account: { data: { parsed: { info: { tokenAmount: { amount } } } } } });
    return ok({ value: [account('4000000'), account('1000000')] });
  }
  if (body.method === 'eth_getBalance') return ok(`0x${units(1.5, 18).toString(16)}`);
  if (body.method === 'eth_call') return ok(empty ? '0x' : word(TOKENS[body.params[0].to] ?? 0n));
  throw new Error(`The suite must not reach ${url.host} ${body.method}`);
}) as typeof fetch;

const w = (coin: string, network: string, address: string, label = '') => ({ coin, network, address, label });
const reset = () => {
  forgetBalances();
  forgetProviderHealth();
  down.clear();
};

async function main() {
  const everything = [
    w('BTC', 'Bitcoin', BTC), w('ETH', 'ERC20', EVM), w('USDT', 'ERC20', EVM), w('USDT', 'BEP20', EVM), w('USDT', 'TRC20', TRON),
    w('USDC', 'Polygon', EVM), w('USDC', 'Solana', SOL), w('SOL', 'Solana', SOL), w('TRX', 'TRC20', TRON),
  ];
  const b = await readBalances(everything);
  const of = (coin: string) => b.coins.find((c) => c.coin === coin)!;
  check('B1', 'USDT on three networks is one amount, 18 decimals and 6 added correctly', fromUnits(of('USDT').units, of('USDT').decimals) === '175' && of('USDT').usdCents === 17_500, of('USDT'));
  check('B2', 'both USDC contracts on Polygon count, and every Solana token account', fromUnits(of('USDC').units, of('USDC').decimals) === '15', of('USDC'));
  check('B3', 'Bitcoin counts confirmed money only', of('BTC').units === 100_000_000n && of('BTC').usdCents === 5_000_000, of('BTC'));
  check('B4', 'ETH and SOL are read as coins', of('ETH').usdCents === 300_000 && of('SOL').usdCents === 20_000);
  check('B5', 'a TRON address never used is zero, not an error', of('TRX').units === 0n && of('TRX').addresses[0].units === 0n);
  check('B6', 'the total is the sum, and complete', b.totalUsdCents === 5_000_000 + 300_000 + 20_000 + 17_500 + 1_500 && b.complete, b.totalUsdCents);
  check('B7', 'the largest comes first', b.coins[0].coin === 'BTC');
  const before = asked;
  await readBalances(everything);
  check('B8', 'asked again within a minute, nothing is read twice', asked === before);

  const twice = planBalances([w('ETH', 'ERC20', EVM), w('ETH', 'ERC20', EVM.toLowerCase(), 'copy')]);
  check('B9', 'one address saved twice counts once', twice.reads.length === 1);
  check('B10', 'Bitcoin capitals are kept, and explorer links go to the address', planBalances([w('BTC', 'Bitcoin', BTC), w('USDT', 'TRC20', TRON), w('SOL', 'Solana', SOL)]).reads.map((r) => r.explorer).join() ===
    `https://mempool.space/address/${BTC},https://tronscan.org/#/address/${TRON},https://solscan.io/account/${SOL}`);

  reset();
  down.add('mempool.space').add('blockstream.info');
  const partial = await readBalances([w('BTC', 'Bitcoin', BTC), w('SOL', 'Solana', SOL)]);
  check('B11', 'a network that does not answer is unknown, never zero', partial.coins.find((c) => c.coin === 'BTC')!.addresses[0].units === null && !partial.complete && partial.totalUsdCents === 20_000, partial);
  down.clear();
  forgetProviderHealth();
  check('B12', 'and is read again as soon as it answers', (await readBalances([w('BTC', 'Bitcoin', BTC)])).complete);

  reset();
  empty = true;
  const none = await readBalances([w('USDT', 'ERC20', EVM)]);
  empty = false;
  check('B13', 'an empty answer from a node is not a zero balance', none.coins[0].addresses[0].units === null && !none.complete);

  reset();
  const doge = await readBalances([w('DOGE', 'Dogecoin', 'D8vFz4p1L37jdg47HXKtSHA5uYLYxbGgPD'), w('USDT', 'Base', EVM), w('SOL', 'Solana', SOL)]);
  check('B14', 'networks that cannot be read are listed, and the total says so', doge.unsupported.length === 2 && !doge.complete && doge.totalUsdCents === 20_000, doge.unsupported);

  reset();
  slow = 400;
  const t = Date.now();
  const late = await readBalances([w('SOL', 'Solana', SOL)], 50);
  check('B15', 'a slow network does not hold the page', Date.now() - t < 350 && late.coins[0].addresses[0].units === null);
  slow = 0;
  await new Promise((r) => setTimeout(r, 450));

  check('B16', 'values are exact for amounts a float cannot hold, and round down', usdCentsOf(123_456_789_012_345_678_901n, 18, '1') === 12_345 && usdCentsOf(999_999n, 6, '0.0099') === 0);
  check('B17', 'amounts are cut for reading, never rounded up', showUnits(1_234_567_999_999_999_999n, 12) === '1,234,567.99999999' && showUnits(1n, 18) === 'less than 0.00000001' && showUnits(0n, 6) === '0' && showUnits(5_000_000n, 6) === '5');
  console.log(`\n${passed} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
