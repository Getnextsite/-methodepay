/**
 * Acceptance suite for ORBIT phase 3: payments found on Bitcoin, Litecoin,
 * Ethereum, BNB Chain, Polygon and Solana. What all networks share is covered by
 * acceptance:tron; this suite covers what differs.
 *
 *   npm run seed               (once, on a local database)
 *   npm run acceptance:chains
 *
 * Uses the real engine and a local database. The blockchains and the price
 * feeds are answers held in this file, so nothing leaves the machine.
 * Refuses any database that is not on this machine, and removes what it created.
 */
import './acceptance/server-only.cjs';
import './acceptance/https-ok.cjs';
import { createHash, randomBytes } from 'node:crypto';
import { randomSolanaAddress } from '../src/lib/orbit/solana-key';
import { getAddress } from 'ethers';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
if (!LOCAL.has(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) {
  console.error('Refusing to run: DATABASE_URL must point at a local database (it writes test orders).');
  process.exit(1);
}
process.env.SMTP_HOST = '';

let passed = 0;
const failed: string[] = [];
function check(id: string, name: string, ok: boolean, detail: unknown = '') {
  if (ok) {
    passed++;
    console.log(`  ok    ${id}  ${name}`);
  } else {
    failed.push(`${id} ${name}`);
    console.log(`  FAIL  ${id}  ${name}  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  }
}

// ---------------------------------------------------------------- pretend blockchains
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58check(body: Buffer): string {
  const sha = (b: Buffer) => createHash('sha256').update(b).digest();
  const raw = Buffer.concat([body, sha(sha(body)).subarray(0, 4)]);
  let n = BigInt(`0x${raw.toString('hex')}`);
  let out = '';
  for (; n > 0n; n /= 58n) out = B58[Number(n % 58n)] + out;
  for (const b of raw) {
    if (b) break;
    out = `1${out}`;
  }
  return out;
}
const btcAddress = () => base58check(Buffer.concat([Buffer.from([0x00]), randomBytes(20)]));
const ltcAddress = () => base58check(Buffer.concat([Buffer.from([0x30]), randomBytes(20)]));
const evmAddress = () => getAddress(`0x${randomBytes(20).toString('hex')}`);

const solAddress = () => randomSolanaAddress();
function base58(raw: Buffer): string {
  let out = '';
  for (let n = BigInt(`0x${raw.toString('hex')}`); n > 0n; n /= 58n) out = B58[Number(n % 58n)] + out;
  return out;
}
type Sol = { id: string; to: string; signer: string; mint: string | null; units: bigint; time: number; final: boolean; ok: boolean };
const sols: Sol[] = [];
const solReads: string[] = [];

type Utxo = { id: string; to: string; from: string; units: bigint; depth: number; time: number; gone?: boolean };
const utxos: Utxo[] = [];
const UTXO_TIP = 900_000;

type Evm = { net: string; id: string; token: string; to: string; units: bigint; block: number; ok: boolean };
const logs: Evm[] = [];
// The coin of the network itself: `token` is 'native'. What an address sent away or got inside a contract is kept apart.
const NATIVE = 'native';
const moves: { net: string; who: string; units: bigint; block: number; sent: number }[] = [];
const SECONDS: Record<string, number> = { eth: 12, bsc: 0.45, polygon: 1.5 };
const START = Math.floor(Date.now() / 1000) - 100_000;
const headOf = (net: string) => Math.floor((Date.now() / 1000 - START) / SECONDS[net]);
const HOSTS: Record<string, string> = {
  'ethereum-rpc.publicnode.com': 'eth', 'eth.drpc.org': 'eth',
  'bsc-rpc.publicnode.com': 'bsc', 'bsc-dataseed.bnbchain.org': 'bsc',
  'polygon-bor-rpc.publicnode.com': 'polygon', 'polygon.drpc.org': 'polygon',
  'cloudflare-eth.com': 'eth', 'gateway.tenderly.co/public/mainnet': 'eth', 'gateway.tenderly.co/public/polygon': 'polygon',
};
const SHORT_MEMORY = ['ethereum-rpc.publicnode.com', 'polygon-bor-rpc.publicnode.com', 'bsc-dataseed.bnbchain.org'];
const LIMIT: Record<string, number> = { 'ethereum-rpc.publicnode.com': 500, 'eth.drpc.org': 100, 'polygon.drpc.org': 100, 'bsc-dataseed.bnbchain.org': 0 };
const down = new Set<string>();
const asked: string[] = [];
let btcUsd = 50_000;
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const hex = (n: number | bigint) => `0x${n.toString(16)}`;
const word = (a: string) => `0x${a.replace(/^0x/, '').toLowerCase().padStart(64, '0')}`;

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const json = (x: unknown) => Response.json(x);
  // The merchant's webhook receiver, which accepts everything.
  if (/coinbase|kraken|coingecko|binance/.test(url.host)) {
    const p = /BTC|XBT|bitcoin/.test(url.search) ? btcUsd : /LTC|litecoin/.test(url.search) ? 80 : /SOL|solana/.test(url.search) ? 100 : /ETH|ethereum/.test(url.search) ? 2_000 : /BNB|binancecoin/.test(url.search) ? 500 : /POL|polygon/.test(url.search) ? 0.5 : 1;
    if (url.host.includes('coinbase')) return json({ data: { rates: { USD: String(p) } } });
    if (url.host.includes('kraken')) return json({ result: { X: { c: [String(p)] } } });
    if (url.host.includes('coingecko')) return json({ bitcoin: { usd: p }, litecoin: { usd: p }, solana: { usd: p }, ethereum: { usd: p }, binancecoin: { usd: p }, 'polygon-ecosystem-token': { usd: p }, tether: { usd: p }, 'usd-coin': { usd: p } });
    return json({ price: String(p) });
  }
  if (down.has(url.host)) return new Response('busy', { status: 503 });

  if (['mempool.space', 'blockstream.info', 'litecoinspace.org'].includes(url.host)) {
    const shape = (t: Utxo) => ({
      txid: t.id,
      status: t.depth ? { confirmed: true, block_height: UTXO_TIP - t.depth + 1, block_time: Math.floor(t.time / 1000) } : { confirmed: false },
      vin: [{ prevout: { scriptpubkey_address: t.from } }],
      vout: [{ scriptpubkey_address: t.to, value: Number(t.units) }, { scriptpubkey_address: t.from, value: 5_000 }],
    });
    if (url.pathname.endsWith('/blocks/tip/height')) return new Response(String(UTXO_TIP));
    const one = /\/tx\/([0-9a-f]{64})$/.exec(url.pathname);
    if (one) {
      const t = utxos.find((x) => x.id === one[1] && !x.gone);
      return t ? json(shape(t)) : new Response('no', { status: 404 });
    }
    const list = /\/address\/([^/]+)\/txs(?:\/chain\/(\w+))?$/.exec(url.pathname);
    if (list) {
      const all = utxos.filter((t) => !t.gone && (t.to === list[1] || t.from === list[1]));
      const mined = all.filter((t) => t.depth).sort((a, b) => b.time - a.time);
      const from = list[2] ? mined.findIndex((t) => t.id === list[2]) + 1 : 0;
      return json([...(list[2] ? [] : all.filter((t) => !t.depth)), ...mined.slice(from, from + 25)].map(shape));
    }
  }

  if (url.host === 'api.mainnet-beta.solana.com' || url.host === 'solana-rpc.publicnode.com') {
    const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: any[] };
    const ok = (result: unknown) => json({ jsonrpc: '2.0', id: 1, result });
    if (method === 'getSlot') return ok(1_000_010);
    if (method === 'getSignaturesForAddress') {
      const rows = sols.filter((s) => (s.mint ? tokenAccount(s.to, s.mint) : s.to) === params[0]).sort((a, b) => b.time - a.time);
      return ok(rows.map((s) => ({ signature: s.id, err: s.ok ? null : { e: 1 }, blockTime: Math.floor(s.time / 1000) })));
    }
    solReads.push(params[0]);
    const s = sols.find((x) => x.id === params[0] && (x.final || params[1].commitment === 'confirmed'));
    if (!s) return ok(null);
    const holder = s.mint ? tokenAccount(s.to, s.mint) : s.to;
    const token = (amount: bigint) => (s.mint ? [{ accountIndex: 1, mint: s.mint, owner: s.to, uiTokenAmount: { amount: String(amount) } }] : []);
    return ok({
      slot: 1_000_000, blockTime: Math.floor(s.time / 1000),
      transaction: { message: { accountKeys: [{ pubkey: s.signer, signer: true }, { pubkey: holder, signer: false }] } },
      meta: {
        err: s.ok ? null : { e: 1 }, preBalances: [9e12, 7_000], postBalances: [8e12, 7_000 + (s.mint ? 0 : Number(s.units))],
        preTokenBalances: token(5n), postTokenBalances: token(5n + s.units),
      },
    });
  }

  const net = HOSTS[url.host] ?? HOSTS[url.host + url.pathname];
  if (!net) throw new Error(`The suite must not reach ${url.host}`);
  const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: any[] };
  asked.push(`${url.host} ${method}`);
  const ok = (result: unknown) => json({ jsonrpc: '2.0', id: 1, result });
  const head = headOf(net);
  if (method === 'eth_blockNumber') return ok(hex(head));
  if (method === 'eth_getBlockByNumber') {
    const n = params[0] === 'latest' ? head : Number(params[0]);
    const inside = logs.filter((l) => l.net === net && l.token === NATIVE && l.block === n);
    return ok({
      number: hex(n), timestamp: hex(Math.floor(START + n * SECONDS[net])),
      ...(params[1] ? { transactions: inside.map((l) => ({ hash: `0x${l.id}`, from: evmAddress(), to: l.to.toLowerCase(), value: hex(l.units) })) } : {}),
    });
  }
  if (method === 'eth_getBalance' || method === 'eth_getTransactionCount') {
    const n = Number(params[1]);
    if (n > head) return json({ jsonrpc: '2.0', id: 1, error: { message: 'header not found' } });
    if (SHORT_MEMORY.includes(url.host) && head - n > 100) return json({ jsonrpc: '2.0', id: 1, error: { message: 'missing trie node' } });
    const own = moves.filter((m) => m.net === net && m.who === params[0] && m.block <= n);
    if (method === 'eth_getTransactionCount') return ok(hex(own.reduce((s, m) => s + m.sent, 0)));
    const got = logs.filter((l) => l.net === net && l.token === NATIVE && l.ok && l.to === params[0] && l.block <= n).reduce((s, l) => s + l.units, 0n);
    return ok(hex(10n ** 20n + got + own.reduce((s, m) => s + m.units, 0n)));
  }
  if (method === 'eth_getLogs') {
    const [f] = params;
    const [from, to] = [Number(f.fromBlock), Number(f.toBlock)];
    if (to - from + 1 > (LIMIT[url.host] ?? 5_000)) return json({ jsonrpc: '2.0', id: 1, error: { message: 'range too large' } });
    return ok(
      logs
        .filter((l) => l.net === net && l.ok && l.block >= from && l.block <= to && f.topics[2].includes(word(l.to)) && f.address.some((a: string) => a.toLowerCase() === l.token.toLowerCase()))
        .map((l) => ({ address: l.token.toLowerCase(), topics: [TRANSFER, word('1'), word(l.to)], data: word(l.units.toString(16)), blockNumber: hex(l.block), transactionHash: `0x${l.id}` })),
    );
  }
  const t = logs.find((l) => l.net === net && `0x${l.id}` === params[0]);
  if (!t) return ok(null);
  if (t.token === NATIVE) {
    if (method === 'eth_getTransactionByHash') return ok({ to: t.to.toLowerCase(), value: hex(t.units) });
    return ok({ status: t.ok ? '0x1' : '0x0', blockNumber: hex(t.block), logs: [] });
  }
  if (method === 'eth_getTransactionByHash') return ok({ to: t.token, value: '0x0' });
  return ok({ status: t.ok ? '0x1' : '0x0', blockNumber: hex(t.block), logs: t.ok ? [{ address: t.token, topics: [TRANSFER, word('1'), word(t.to)], data: word(t.units.toString(16)) }] : [] });
}) as typeof fetch;

const pay = (to: string, units: bigint, over: Partial<Utxo> = {}): Utxo => {
  const t: Utxo = { id: randomBytes(32).toString('hex'), to, from: btcAddress(), units, depth: 0, time: Date.now(), ...over };
  utxos.push(t);
  return t;
};

const paySol = (to: string, units: bigint, over: Partial<Sol> = {}): Sol => {
  const s: Sol = { id: base58(Buffer.concat([Buffer.from([200]), randomBytes(63)])), to, signer: solAddress(), mint: USDC_MINT, units, time: Date.now(), final: true, ok: true, ...over };
  sols.push(s);
  return s;
};
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
let tokenAccount: (owner: string, mint: string) => string;

async function main() {
  ({ tokenAccount } = await import('../src/lib/orbit/solana'));
  const { prisma } = await import('../src/lib/db');
  const engine = await import('../src/lib/orbit/engine');
  const { orbitNetwork } = await import('../src/lib/orbit/registry');
  const { addAddresses } = await import('../src/lib/orbit/addresses');
  const { toUnits } = await import('../src/lib/orbit/units');
  const { createOrder } = await import('../src/lib/orders');
  const { checkOrderOnChain } = await import('../src/lib/chain/reconcile');
  const { forgetProviderHealth } = await import('../src/lib/orbit/providers');

  const round = async () => {
    await prisma.cryptoScanState.updateMany({ where: { lastRunAt: { gt: new Date(Date.now() - 60_000) } }, data: { lastRunAt: new Date(Date.now() - 60_000) } });
    return engine.tick();
  };
  const tokenOf = (net: 'eth' | 'bsc' | 'polygon', coin: string) => orbitNetwork(net).tokens.find((t) => t.coin === coin)!;
  const send = (net: 'eth' | 'bsc' | 'polygon', to: string, units: bigint, over: Partial<Evm> = {}): Evm => {
    const l: Evm = { net, id: randomBytes(32).toString('hex'), token: tokenOf(net, 'USDT').address, to, units, block: headOf(net), ok: true, ...over };
    logs.push(l);
    return l;
  };

  const RUN = randomBytes(4).toString('hex');
  const account = await prisma.account.create({ data: { name: `Chains ${RUN}`, slug: `chains-${RUN}`, planTier: 'PROFESSIONAL' } });
  const actor = { accountId: account.id, email: `admin-${RUN}@example.com` };
  const product = await prisma.product.create({ data: { accountId: account.id, name: 'Chains test', slug: `chains-${RUN}`, priceCents: 2500, currency: 'USD', active: true } });
  await prisma.notificationSettings.create({ data: { accountId: account.id, chainVerify: { enabled: true, mode: 'auto', watch: true } } });

  const A = { btc: btcAddress(), ltc: ltcAddress(), evm: evmAddress(), sol: solAddress() };
  await addAddresses(actor, 'BTC', [{ network: 'Bitcoin', address: A.btc }]);
  await addAddresses(actor, 'LTC', [{ network: 'Litecoin', address: A.ltc }]);
  // One address on three networks, as wallets such as MetaMask give it.
  await addAddresses(actor, 'USDT', [{ network: 'ERC20', address: A.evm }, { network: 'BEP20', address: A.evm }, { network: 'Polygon', address: A.evm }]);

  await addAddresses(actor, 'USDC', [{ network: 'Solana', address: A.sol }]);
  await addAddresses(actor, 'SOL', [{ network: 'Solana', address: A.sol }]);

  const { chainOf } = await import('../src/lib/chain/networks');
  const wallets = await prisma.wallet.findMany({ where: { accountId: account.id } });
  const walletOn = (net: string) => wallets.find((w) => chainOf(w.coin, w.network) === net)!.id;
  const newOrder = async () => {
    const o = await createOrder({ accountId: account.id, product, buyerName: 'Amina', buyerEmail: `b-${randomBytes(3).toString('hex')}@example.com`, paymentMethod: 'crypto' });
    return prisma.order.update({ where: { id: o.id }, data: { paymentMethod: 'crypto' } });
  };
  const open = async (nonce: string, net: string, coin?: string) => {
    const q = await engine.openSession(nonce, coin ? wallets.find((w) => w.coin === coin)!.id : walletOn(net));
    if (q.state !== 'open') throw new Error(`No quote on ${net}: ${q.state}`);
    const decimals = net === 'solana' ? (coin === 'SOL' ? 9 : 6) : net === 'btc' || net === 'ltc' ? 8 : tokenOf(net as 'eth', 'USDT').decimals;
    return { ...q, units: toUnits(q.amount, decimals) };
  };
  const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
  const sessionOf = (orderId: string) => prisma.cryptoPaymentSession.findFirstOrThrow({ where: { orderId }, include: { transfer: true } });

  try {
    console.log('\nBitcoin');
    const b1 = await newOrder();
    const q1 = await open(b1.nonce, 'btc');
    check('B1', '$25 at $50,000 is 50,000 satoshi and at most 300 more', q1.units > 50_000n && q1.units <= 50_300n, q1.amount);
    const p1 = pay(A.btc, q1.units);
    await round();
    check('B2', 'it is seen before it is in a block, and not yet paid', (await sessionOf(b1.id)).status === 'DETECTED' && (await status(b1.id)) === 'AWAITING_VERIFICATION');
    // The price falls and the block is mined long after the quote ended.
    btcUsd = 40_000;
    p1.depth = 6;
    p1.time = Date.now() + 50 * 60_000;
    await round();
    check('B3', 'then it is paid, at the rate of the moment it was sent', (await status(b1.id)) === 'PAID' && (await sessionOf(b1.id)).status === 'CONFIRMED');
    btcUsd = 50_000;

    const b2 = await newOrder();
    const q2 = await open(b2.nonce, 'btc');
    const low = pay(A.btc, q2.units);
    await round();
    low.gone = true;
    const high = pay(A.btc, q2.units);
    await round();
    await round();
    const s2 = await sessionOf(b2.id);
    check('B4', 'a payment sent again with a higher fee is followed', s2.status === 'DETECTED' && s2.transfer?.txid === high.id, s2.transfer?.txid);
    high.depth = 6;
    await round();
    check('B5', 'and paid once', (await status(b2.id)) === 'PAID' && (await prisma.cryptoLedgerEntry.count({ where: { orderId: b2.id } })) === 1);
    check('B6', 'the replaced one is not shown to the merchant', (await engine.paymentsToCheck(account.id)).items.length === 0);

    const b3 = await newOrder();
    const q3 = await open(b3.nonce, 'btc');
    pay(btcAddress(), q3.units, { from: A.btc });
    pay(A.btc, q3.units, { from: A.btc });
    await round();
    check('B7', "the merchant's own spending pays nothing", (await status(b3.id)) === 'PENDING');
    // A block's clock may be behind: mined an hour "before" the quote.
    for (let i = 0; i < 60; i += 1) pay(A.btc, 200n + BigInt(i), { depth: 2, time: Date.now() });
    pay(A.btc, q3.units, { depth: 6, time: Date.now() - 60 * 60_000 });
    await round();
    check('B8', 'found behind 60 newer payments, in a block whose clock is an hour behind', (await status(b3.id)) === 'PAID');

    const b4 = await newOrder();
    const q4 = await open(b4.nonce, 'btc');
    pay(A.btc, q4.units, { depth: 10, time: Date.now() - 5 * 3_600_000 });
    await round();
    check('B9', 'the same amount five hours before the quote is somebody else', (await status(b4.id)) === 'PENDING');
    down.add('mempool.space');
    pay(A.btc, q4.units, { depth: 6 });
    await round();
    check('B10', 'the second source takes over when the first is down', (await status(b4.id)) === 'PAID');
    down.clear();
    forgetProviderHealth();

    const b5 = await newOrder();
    const q5 = await open(b5.nonce, 'btc');
    pay(A.btc, q5.units);
    await round();
    await prisma.$executeRaw`UPDATE crypto_payment_sessions SET "updatedAt" = now() AT TIME ZONE 'utc' - interval '5 hours', "expiresAt" = now() AT TIME ZONE 'utc' - interval '5 hours' WHERE "accountId" = ${account.id}`;
    check('B11', 'a payment stuck for hours no longer keeps the worker busy', (await round()).nextMs === 1_800_000 && (await sessionOf(b5.id)).status === 'DETECTED');

    console.log('\nLitecoin');
    const l1 = await newOrder();
    const lq = await open(l1.nonce, 'ltc');
    pay(A.ltc, lq.units, { depth: 12 });
    await round();
    check('C1', 'found and paid', (await status(l1.id)) === 'PAID', lq.amount);

    console.log('\nEthereum, BNB Chain and Polygon');
    for (const [id, net] of [['E1', 'eth'], ['E2', 'bsc'], ['E3', 'polygon']] as const) {
      const o = await newOrder();
      const q = await open(o.nonce, net);
      const { decimals } = tokenOf(net, 'USDT');
      const l = send(net, A.evm, q.units, { block: headOf(net) + 1_000 });
      await round();
      const early = await status(o.id);
      l.block = headOf(net);
      await round();
      const seen = (await sessionOf(o.id)).status;
      l.block = headOf(net) - 400;
      await round();
      check(id, `USDT with ${decimals} decimals on ${net}: seen, then paid after its confirmations`, early === 'PENDING' && seen === 'DETECTED' && (await status(o.id)) === 'PAID', [early, seen, await status(o.id), q.amount]);
    }

    const e4 = await newOrder();
    const x4 = await open(e4.nonce, 'polygon');
    send('polygon', A.evm, x4.units, { token: evmAddress() });
    send('polygon', A.evm, x4.units, { ok: false });
    send('polygon', A.evm, x4.units, { token: tokenOf('polygon', 'USDC').address });
    await round();
    check('E4', 'a fake USDT, a failed transfer and another coin pay nothing', (await status(e4.id)) === 'PENDING');

    const e5 = await newOrder();
    const x5 = await open(e5.nonce, 'bsc');
    const wrongNet = send('polygon', A.evm, x5.units / 10n ** 12n);
    await round();
    check('E5', 'the same amount on another network does not pay it', (await status(e5.id)) === 'PENDING' && wrongNet.ok);

    const thief = await newOrder();
    const owner = await newOrder();
    const xo = await open(owner.nonce, 'eth');
    const theirs = send('eth', A.evm, xo.units, { block: headOf('eth') - 4 });
    await prisma.order.update({ where: { id: thief.id }, data: { paymentReference: `0x${theirs.id}`, status: 'AWAITING_VERIFICATION' } });
    const stolen = await checkOrderOnChain(thief.id);
    check('E6', "pasting another buyer's transaction ID does not work here either", stolen?.status !== 'verified' && (await status(thief.id)) !== 'PAID', stolen);

    down.add('ethereum-rpc.publicnode.com').add('gateway.tenderly.co');
    asked.length = 0;
    await round();
    check('E7', 'the next source takes over, within its smaller limit', ['DETECTED', 'CONFIRMED'].includes((await sessionOf(owner.id)).status) && asked.includes('eth.drpc.org eth_getLogs'), [(await sessionOf(owner.id)).status, [...new Set(asked)]]);
    down.clear();
    forgetProviderHealth();

    const e8 = await newOrder();
    const x8 = await open(e8.nonce, 'bsc');
    // Nobody looked for twelve hours: more blocks than one look may read.
    await prisma.cryptoPaymentSession.updateMany({ where: { orderId: e8.id }, data: { createdAt: new Date(Date.now() - 12 * 3_600_000) } });
    await prisma.cryptoScanState.deleteMany({ where: { id: `bsc:${A.evm}` } });
    send('bsc', A.evm, x8.units, { block: headOf('bsc') - 400 });
    await round();
    const first = (await sessionOf(e8.id)).status;
    await round();
    check('E8', 'after a long stop it catches up over two looks and misses nothing', first === 'OPEN' && (await status(e8.id)) === 'PAID', [first, await status(e8.id)]);
    check('E9', "BNB Chain's own node, which refuses this question, is not asked it", !asked.includes('bsc-dataseed.bnbchain.org eth_getLogs'));

    const e10 = await newOrder();
    const x10 = await open(e10.nonce, 'eth');
    down.add('ethereum-rpc.publicnode.com').add('eth.drpc.org').add('gateway.tenderly.co').add('cloudflare-eth.com');
    const bad = await round();
    check('E10', 'with every source down nothing is lost or guessed', bad.errors > 0 && (await sessionOf(e10.id)).status === 'OPEN');
    down.clear();
    forgetProviderHealth();
    await prisma.cryptoPaymentSession.updateMany({ where: { orderId: e10.id }, data: { createdAt: new Date(Date.now() - 10 * 60_000) } });
    send('eth', A.evm, x10.units, { block: headOf('eth') - 20 });
    await round();
    check('E11', 'and it is found afterwards', (await status(e10.id)) === 'PAID');
    const links = (await prisma.order.findUniqueOrThrow({ where: { id: e10.id } })).paymentReference;
    check('E12', 'the order shows the transaction ID the way explorers do', /^0x[0-9a-f]{64}$/.test(links ?? ''), links);

    console.log('\nSolana');
    const s1 = await newOrder();
    const y1 = await open(s1.nonce, 'solana', 'USDC');
    const u1 = paySol(A.sol, y1.units, { final: false });
    await round();
    check('S1', 'USDC is seen, and not paid before the network calls it final', (await sessionOf(s1.id)).status === 'DETECTED' && (await status(s1.id)) === 'AWAITING_VERIFICATION');
    u1.final = true;
    await round();
    const ref = (await prisma.order.findUniqueOrThrow({ where: { id: s1.id } })).paymentReference;
    check('S2', 'then it is paid, and the transaction ID is kept to the letter', (await status(s1.id)) === 'PAID' && ref === u1.id, ref);

    const s3 = await newOrder();
    const y3 = await open(s3.nonce, 'solana', 'SOL');
    check('S3', '$25 at $100 is 0.25 SOL and at most 0.001 more', y3.units > 250_000_000n && y3.units <= 251_000_000n, y3.amount);
    paySol(A.sol, y3.units, { mint: null });
    await round();
    check('S4', 'SOL is found and paid', (await status(s3.id)) === 'PAID');

    const s5 = await newOrder();
    const y5 = await open(s5.nonce, 'solana', 'USDC');
    paySol(A.sol, y5.units, { mint: solAddress() });
    paySol(A.sol, y5.units, { ok: false });
    paySol(A.sol, y5.units, { signer: A.sol });
    paySol(solAddress(), y5.units);
    await round();
    check('S5', "a fake USDC, a failed payment, the merchant's own and somebody else's pay nothing", (await status(s5.id)) === 'PENDING');

    solReads.length = 0;
    await round();
    await round();
    check('S6', 'what was read once is not read again', solReads.length === 0, solReads.length);
    for (let i = 0; i < 45; i += 1) paySol(A.sol, 7n, { time: Date.now() - 3_000 });
    paySol(A.sol, y5.units);
    await round();
    const half = await status(s5.id);
    await round();
    check('S7', 'behind 45 tiny transfers it is found on the second look', half === 'PENDING' && (await status(s5.id)) === 'PAID', half);

    const s8 = await newOrder();
    const pasted = paySol(A.sol, 25_000_000n);
    await prisma.order.update({ where: { id: s8.id }, data: { paymentReference: pasted.id, status: 'AWAITING_VERIFICATION' } });
    await checkOrderOnChain(s8.id);
    check('S8', 'a pasted Solana transaction ID is verified too', (await status(s8.id)) === 'PAID');

    const s9 = await newOrder();
    const y9 = await open(s9.nonce, 'solana', 'USDC');
    down.add('solana-rpc.publicnode.com');
    paySol(A.sol, y9.units);
    await round();
    check('S9', 'the second source takes over when the first is down', (await status(s9.id)) === 'PAID');
    down.clear();
    forgetProviderHealth();

    console.log('\nThe Crypto payments screen');
    const screen = await import('../src/lib/orbit/payments');
    const all = { query: '', page: 1, perPage: 100 };
    const before = await screen.listCryptoPayments(account.id, { ...all, filter: '' });
    const rowOf = (ref: string) => before.rows.find((r) => r.ref === ref);
    check('V1', 'a found payment is listed with its exact amount and a link', rowOf(s1.ref)?.state.label === 'Paid' && rowOf(s1.ref)?.crypto?.amount === y1.amount && rowOf(s1.ref)?.url === `https://solscan.io/tx/${u1.id}`, rowOf(s1.ref));
    check('V2', 'so is one the buyer reported', rowOf(s8.ref)?.state.label === 'Paid' && rowOf(s8.ref)?.crypto?.amount === '25', rowOf(s8.ref));
    const sum = await screen.cryptoSummary(account.id);
    const usdc = sum.byCoin.find((c) => c.network === 'solana' && c.coin === 'USDC');
    const exact = y1.units + y5.units + y9.units + 25_000_000n;
    check('V3', 'totals per coin are exact', usdc?.payments === 4 && toUnits(usdc.amount, 6) === exact, [usdc, String(exact)]);
    const waiting = await newOrder();
    await open(waiting.nonce, 'solana', 'USDC');
    const w = (await screen.listCryptoPayments(account.id, { ...all, filter: 'waiting' })).rows.find((r) => r.ref === waiting.ref);
    check('V4', 'an unpaid order shows what was asked for, not a payment', w?.crypto?.expected === true && !w.txid, w);

    const wrong = paySol(A.sol, 10_000_000n);
    await round();
    const transfer = await prisma.cryptoTransfer.findFirstOrThrow({ where: { accountId: account.id, txid: wrong.id } });
    const rival = await prisma.account.create({ data: { name: `Rival ${RUN}`, slug: `rival-${RUN}`, planTier: 'PROFESSIONAL' } });
    const foreign = await screen.assignPayment(rival.id, transfer.id, waiting.id, 'rival');
    check('V5', 'another store can neither see nor use it', Boolean(foreign.error) && (await screen.listCryptoPayments(rival.id, { ...all, filter: '' })).total === 0);
    await prisma.account.delete({ where: { id: rival.id } });
    check('V6', 'nor can it pay an order that is already paid', Boolean((await screen.assignPayment(account.id, transfer.id, s1.id, 'me')).error));
    wrong.final = false;
    check('V7', 'nor before the network confirmed it', /not confirmed/.test((await screen.assignPayment(account.id, transfer.id, waiting.id, 'me')).error ?? ''));
    wrong.final = true;
    const rivalOrder = await newOrder();
    const both = await Promise.all([screen.assignPayment(account.id, transfer.id, waiting.id, 'me'), screen.assignPayment(account.id, transfer.id, rivalOrder.id, 'me')]);
    const paidNow = [await status(waiting.id), await status(rivalOrder.id)];
    check('V8', 'matched to two orders at once, it pays exactly one', both.filter((r) => r.ref).length === 1 && paidNow.filter((s) => s === 'PAID').length === 1, [both, paidNow]);
    check('V9', 'and leaves the list, with one line in the ledger', !(await engine.paymentsToCheck(account.id)).items.some((i) => i.id === transfer.id) && (await prisma.cryptoLedgerEntry.count({ where: { transferId: transfer.id } })) === 1);

    const short = await prisma.order.findUniqueOrThrow({ where: { id: both[0].ref ? waiting.id : rivalOrder.id }, include: { cryptoSessions: { include: { transfer: true } } } });
    const other = await prisma.cryptoTransfer.findFirstOrThrow({ where: { accountId: account.id, txid: { not: wrong.id }, sessionId: { not: null } } });
    const mixed = screen.cryptoRow({ ...short, cryptoSessions: [{ ...(await prisma.cryptoPaymentSession.findFirstOrThrow({ where: { accountId: account.id } })), status: 'REVIEW', transfer: other }] });
    check('V10', 'a short payment under review is not shown as the one that paid', mixed.txid === wrong.id && mixed.crypto?.amount === '10', mixed);

    console.log('\nWrong amounts');
    const { fromUnits } = await import('../src/lib/orbit/units');
    // The merchant's system listens from here on. Deliveries are recorded even though the suite reaches nobody.
    await prisma.webhookEndpoint.create({ data: { accountId: account.id, url: 'https://hooks.example.com/methodepay', secret: 'whsec_test' } });
    // Earlier quotes on this address no longer count, so each case stands alone.
    const fresh = async () => {
      await prisma.cryptoPaymentSession.updateMany({ where: { accountId: account.id, status: 'OPEN' }, data: { status: 'EXPIRED', slot: null } });
      await prisma.cryptoPaymentSession.updateMany({ where: { accountId: account.id }, data: { expiresAt: new Date(Date.now() - 3 * 3_600_000) } });
    };
    const rule = (shortBps: number) =>
      prisma.notificationSettings.update({ where: { accountId: account.id }, data: { chainVerify: { enabled: true, mode: 'auto', watch: true, shortBps } } });
    const events = (orderId: string, type: string) => prisma.orderEvent.count({ where: { orderId, type } });
    const quoteUsdc = async () => {
      await fresh();
      const o = await newOrder();
      return { o, q: await open(o.nonce, 'solana', 'USDC') };
    };

    await rule(100);
    const w1 = await quoteUsdc();
    paySol(A.sol, (w1.q.units * 995n) / 1000n);
    await round();
    check('W1', 'half a percent short pays when the store accepts 1%, and says so', (await status(w1.o.id)) === 'PAID' && (await events(w1.o.id, 'short_accepted')) === 1);

    await rule(0);
    const w2 = await quoteUsdc();
    const part1 = paySol(A.sol, 20_000_000n);
    await round();
    const v1 = await engine.pokeOrder(w2.o.id);
    const rest1 = v1.state === 'partial' ? toUnits(v1.amount, 6) : 0n;
    const owed1 = w2.q.units - 20_000_000n;
    check('W2', 'short by a fifth: the buyer sees what came and the rest to send', (await status(w2.o.id)) === 'PENDING' && v1.state === 'partial' && v1.received === '20' && rest1 > owed1 && rest1 <= owed1 + 200_000n, v1);
    const nextQuote = await engine.openSession(w2.o.nonce, wallets.find((w) => w.coin === 'SOL')!.id);
    check('W3', 'whatever coin they pick next, the rest is asked for in the first one', nextQuote.state === 'open' && nextQuote.coin === 'USDC' && v1.state === 'partial' && nextQuote.amount === v1.amount, nextQuote);

    paySol(A.sol, rest1 - 1_000_000n);
    await round();
    const v2 = await engine.pokeOrder(w2.o.id);
    const got = 20_000_000n + rest1 - 1_000_000n;
    const rest2 = v2.state === 'partial' ? toUnits(v2.amount, 6) : 0n;
    check('W4', 'short again, it asks for what is still missing', v2.state === 'partial' && toUnits(v2.received, 6) === got && rest2 >= w2.q.units - got && rest2 <= w2.q.units - got + 200_000n, [v2, fromUnits(got, 6)]);

    const last = paySol(A.sol, rest2, { final: false });
    await round();
    check('W5', 'not paid while the last part is not final', (await status(w2.o.id)) === 'AWAITING_VERIFICATION');
    last.final = true;
    part1.final = false;
    await round();
    check('W6', 'nor while an earlier part is not', (await status(w2.o.id)) === 'AWAITING_VERIFICATION');
    part1.final = true;
    await round();
    const lines = await prisma.cryptoLedgerEntry.findMany({ where: { orderId: w2.o.id } });
    check('W7', 'then paid, one ledger line per part, adding up to the order', (await status(w2.o.id)) === 'PAID' && lines.length === 3 && lines.reduce((s, l) => s + l.fiatCents, 0) === w2.o.amountCents, lines.map((l) => l.fiatCents));
    const row = (await screen.listCryptoPayments(account.id, { ...all, filter: 'paid', query: w2.o.ref })).rows[0];
    check('W8', 'the screen shows all three parts together', toUnits(row?.crypto?.amount ?? '0', 6) === got + rest2, row?.crypto);

    const w9 = await quoteUsdc();
    paySol(A.sol, w9.q.units + 5_000_000n);
    await round();
    check('W9', 'five USDC too much: paid, and the merchant is told', (await status(w9.o.id)) === 'PAID' && (await events(w9.o.id, 'overpaid')) === 1);

    await fresh();
    const [w10, w11] = [await newOrder(), await newOrder()];
    await open(w10.nonce, 'solana', 'USDC');
    await open(w11.nonce, 'solana', 'USDC');
    paySol(A.sol, 24_000_000n);
    await round();
    const listed = (await engine.paymentsToCheck(account.id)).items.some((i) => i.kind === 'unmatched' && i.amount === '24 USDC');
    check('W10', 'near two quotes at once, it is left for the merchant', (await status(w10.id)) === 'PENDING' && (await status(w11.id)) === 'PENDING' && listed);

    const w12 = await quoteUsdc();
    paySol(A.sol, 10_000_000n);
    await round();
    check('W11', 'less than half is not taken for a part', (await status(w12.o.id)) === 'PENDING' && (await prisma.cryptoPaymentSession.count({ where: { orderId: w12.o.id, status: 'PARTIAL' } })) === 0);

    const w13 = await quoteUsdc();
    await prisma.cryptoPaymentSession.updateMany({ where: { orderId: w13.o.id }, data: { expiresAt: new Date(Date.now() - 3_600_000) } });
    paySol(A.sol, w13.q.units - 1_000_000n);
    await round();
    check('W12', 'sent long after the quote ran out, a near amount is left for the merchant', (await status(w13.o.id)) === 'PENDING' && (await prisma.cryptoPaymentSession.count({ where: { orderId: w13.o.id, status: 'PARTIAL' } })) === 0);

    const w14 = await quoteUsdc();
    paySol(A.sol, 15_000_000n);
    await round();
    const parted = (await engine.pokeOrder(w14.o.id)).state;
    await prisma.$executeRaw`UPDATE crypto_payment_sessions SET "updatedAt" = now() - interval '25 hours' WHERE "orderId" = ${w14.o.id} AND status = 'PARTIAL'`;
    await round();
    const after = await prisma.cryptoPaymentSession.findMany({ where: { orderId: w14.o.id } });
    check('W13', 'if the rest never comes, after a day the merchant decides', parted === 'partial' && after.some((s) => s.status === 'REVIEW') && !after.some((s) => s.status === 'OPEN' || s.status === 'PARTIAL') && (await engine.pokeOrder(w14.o.id)).state === 'review', after.map((s) => s.status));

    console.log('\nTelling the merchant’s systems');
    type Payment = { state: string; order_ref: string; amount_asked: string; amount_received: string; over_by: string | null; short_by: string | null; payments: { status: string; explorer_url: string }[] };
    const sent = async (ref: string) =>
      (await prisma.webhookDelivery.findMany({ where: { endpoint: { accountId: account.id } }, orderBy: { createdAt: 'asc' } }))
        .map((d) => ({ event: d.event, data: d.payload as unknown as Payment }))
        .filter((d) => d.event.startsWith('crypto.') && d.data.order_ref === ref);
    const hooked = await sent(w2.o.ref);
    check('K1', 'a payment in three parts: part, part, seen, confirmed, in that order', hooked.map((d) => d.event.slice(15)).join() === 'partial,partial,detected,confirmed', hooked.map((d) => d.event));
    const done = hooked[hooked.length - 1]?.data;
    check('K2', 'the last one carries the amounts as text and all three transactions', done?.state === 'confirmed' && done.payments.length === 3 && toUnits(done.amount_received, 6) === got + rest2 && done.payments.every((p) => p.status === 'confirmed' && p.explorer_url.startsWith('https://solscan.io/tx/')), done);
    check('K3', 'while part paid, it says how much is short', hooked[0]?.data.state === 'part_paid' && toUnits(hooked[0].data.short_by ?? '0', 6) === w2.q.units - 20_000_000n, hooked[0]?.data);
    const over = (await sent(w9.o.ref)).find((d) => d.event === 'crypto.payment_confirmed')?.data;
    check('K4', 'an overpayment says by how much', over?.over_by === '5' && over.short_by === null, over);
    check('K5', 'a part whose rest never came is sent for review', (await sent(w14.o.ref)).some((d) => d.event === 'crypto.payment_review' && d.data.state === 'to_check'));
    check('K6', 'payments left for the merchant send nothing', (await sent(w10.ref)).length === 0 && (await sent(w11.ref)).length === 0);

    const { mintApiKey } = await import('../src/lib/api-keys');
    const key = await mintApiKey(account.id, 'chains', ['read']);
    const call = async (path: string, mod: { GET: (r: Request, c?: any) => Promise<Response> }, params?: object) => {
      const r = await mod.GET(new Request(`http://localhost/api/v1/${path}`, { headers: { authorization: `Bearer ${key.token}` } }), params ? { params } : undefined);
      return { code: r.status, body: (await r.json()) as any };
    };
    const listing = await import('../src/app/api/v1/crypto/payments/route');
    const single = await import('../src/app/api/v1/crypto/payments/[ref]/route');
    const book = await import('../src/app/api/v1/crypto/ledger/route');
    const paidList = await call('crypto/payments?state=paid&limit=100', listing);
    check('A1', 'the API lists paid crypto payments of this store only', paidList.code === 200 && paidList.body.data.length > 0 && paidList.body.data.every((p: Payment) => p.state === 'confirmed'), paidList.body.data?.length);
    const one = await call(`crypto/payments/${w2.o.ref.toLowerCase()}`, single, { ref: w2.o.ref.toLowerCase() });
    check('A2', 'one order by its reference, the same as the webhook said', one.code === 200 && one.body.data.amount_received === done?.amount_received && one.body.data.payments.length === 3, one.body);
    const ledgerPage = await call('crypto/ledger?limit=500', book);
    const mine = ledgerPage.body.data.filter((l: { order_ref: string }) => l.order_ref === w2.o.ref);
    check('A3', 'the ledger has one line per part, with the order value split exactly', ledgerPage.code === 200 && mine.length === 3 && mine.reduce((s: number, l: { value: string }) => s + Math.round(Number(l.value) * 100), 0) === w2.o.amountCents, mine);
    const firstPage = await call('crypto/ledger?limit=2', book);
    const nextPage = await call(`crypto/ledger?limit=2&starting_after=${firstPage.body.next_cursor}`, book);
    check('A4', 'the ledger pages without repeating a line', firstPage.body.has_more && !nextPage.body.data.some((l: { id: string }) => firstPage.body.data.some((f: { id: string }) => f.id === l.id)));
    const rivalKey = await prisma.account.create({ data: { name: `Other ${RUN}`, slug: `other-${RUN}`, planTier: 'PROFESSIONAL' } });
    const otherKey = await mintApiKey(rivalKey.id, 'other', ['read']);
    const peek = await single.GET(new Request('http://localhost/x', { headers: { authorization: `Bearer ${otherKey.token}` } }), { params: Promise.resolve({ ref: w2.o.ref }) });
    check('A5', "another store's key cannot read it", peek.status === 404);
    await prisma.account.delete({ where: { id: rivalKey.id } });
    check('A6', 'bad input is refused plainly', (await call('crypto/payments?state=everything', listing)).code === 400 && (await call('crypto/ledger?since=yesterday', book)).code === 400 && (await single.GET(new Request('http://localhost/x'), { params: Promise.resolve({ ref: 'X' }) })).status === 401);

    console.log('\nRefunds');
    const refunds = await import('../src/lib/orbit/refunds');
    const buyer = solAddress();
    const sentBack = paySol(buyer, 5_000_000n, { signer: A.sol });
    const part = await refunds.recordCryptoRefund(account.id, w9.o.id, { txid: sentBack.id, to: buyer, wholeOrder: false, actor: 'me' });
    const negative = await prisma.cryptoLedgerEntry.findMany({ where: { orderId: w9.o.id, units: { lt: 0 } } });
    const described = await (await import('../src/lib/orbit/api')).cryptoPaymentOf(w9.o.id);
    check('R1', 'the extra 5 USDC sent back: checked, recorded, the order stays paid', 'amount' in part && part.amount === '5' && (await status(w9.o.id)) === 'PAID' && negative.length === 1 && negative[0].fiatCents < 0 && described?.amount_refunded === '5' && described.refunds[0]?.to === buyer, [part, described?.refunds]);
    const twice = await refunds.recordCryptoRefund(account.id, w9.o.id, { txid: sentBack.id, to: buyer, wholeOrder: false, actor: 'me' });
    check('R2', 'recording it twice changes nothing', 'already' in twice && twice.already === true && (await prisma.cryptoLedgerEntry.count({ where: { orderId: w9.o.id, units: { lt: 0 } } })) === 1);
    check('R3', 'the merchant’s webhook hears of it', (await sent(w9.o.ref)).some((d) => d.event === 'crypto.refund_recorded'));
    const own = paySol(A.sol, 5_000_000n);
    const toSelf = await refunds.recordCryptoRefund(account.id, w9.o.id, { txid: own.id, to: A.sol, wholeOrder: false, actor: 'me' });
    check('R4', 'money sent to the store’s own address is no refund', 'error' in toSelf && /own payout/.test(toSelf.error), toSelf);
    const slow = paySol(buyer, 1_000_000n, { signer: A.sol, final: false });
    const early = await refunds.recordCryptoRefund(account.id, w9.o.id, { txid: slow.id, to: buyer, wholeOrder: false, actor: 'me' });
    check('R5', 'not recorded before the network calls it final', 'error' in early && /not confirmed/.test(early.error), early);
    const elsewhere = paySol(solAddress(), 1_000_000n, { signer: A.sol });
    const wrongTo = await refunds.recordCryptoRefund(account.id, w9.o.id, { txid: elsewhere.id, to: buyer, wholeOrder: false, actor: 'me' });
    check('R6', 'nor when it went to another address than the one given', 'error' in wrongTo && (await prisma.cryptoLedgerEntry.count({ where: { orderId: w9.o.id, units: { lt: 0 } } })) === 1, wrongTo);

    const writeKey = await mintApiKey(account.id, 'chains rw', ['read', 'write']);
    const refundRoute = await import('../src/app/api/v1/crypto/payments/[ref]/refund/route');
    const post = (token: string, ref: string, body: object) =>
      refundRoute.POST(new Request('http://localhost/x', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve({ ref }) });
    const whole = paySol(buyer, w1.q.units, { signer: A.sol });
    check('R7', 'a read-only key cannot record one', (await post(key.token, w1.o.ref, { txid: whole.id, to: buyer })).status === 403);
    const viaApi = await post(writeKey.token, w1.o.ref, { txid: whole.id, to: buyer, reason: 'Out of stock' });
    const viaBody = (await viaApi.json()) as { data: { order_status: string; refunds: unknown[] } };
    const book2 = (await call('crypto/ledger?limit=500', book)).body.data.filter((l: { order_ref: string; kind: string }) => l.order_ref === w1.o.ref && l.kind === 'refund');
    check('R8', 'a whole refund through the API: refunded, and a negative ledger line worth the whole order', viaApi.status === 200 && viaBody.data.order_status === 'REFUNDED' && book2.length === 1 && book2[0].value === '-25.00' && book2[0].amount.startsWith('-'), [viaBody.data, book2]);
    const reuse = await post(writeKey.token, w9.o.ref, { txid: whole.id, to: buyer, whole_order: false });
    check('R9', 'the same transaction cannot refund a second order', reuse.status === 422, await reuse.text());
    const unpaid = await refunds.recordCryptoRefund(account.id, w10.id, { txid: whole.id, to: buyer, wholeOrder: true, actor: 'me' });
    check('R10', 'an unpaid order cannot be refunded', 'error' in unpaid);

    console.log('\nWatching the watcher');
    const health = await import('../src/lib/orbit/health');
    const beat = (at: Date) => prisma.cryptoScanState.upsert({ where: { id: 'worker' }, create: { id: 'worker', lastOkAt: at }, update: { lastOkAt: at } });
    const answer = async () => {
      const { GET } = await import('../src/app/api/health/orbit/route');
      const r = await GET();
      return { code: r.status, body: (await r.json()) as { ok: boolean; worker: string } };
    };
    await prisma.cryptoScanState.deleteMany({ where: { OR: [{ id: 'worker' }, { id: { startsWith: 'alert:' } }] } });
    check('H1', 'no worker ever is not an outage', (await answer()).code === 200 && (await answer()).body.worker === 'never');
    await beat(new Date(Date.now() - 2 * 3_600_000));
    const late = await answer();
    const opened = await health.checkOrbit({ force: true });
    const again = await health.checkOrbit({ force: true });
    check('H2', 'a worker silent for two hours: 503, and one alert, not two', late.code === 503 && late.body.worker === 'late' && opened.opened.join() === 'worker' && again.opened.length === 0, [late, opened, again]);
    await beat(new Date());
    const back = await health.checkOrbit({ force: true });
    check('H3', 'when it reports again, one "running again" message', back.closed.join() === 'worker' && (await answer()).code === 200, back);
    check('H4', 'looked at most every five minutes unless forced', (await health.checkOrbit()).opened.length === 0 && (await health.checkOrbit()).closed.length === 0);
    const place = `solana:${A.sol}`;
    await prisma.cryptoScanState.update({ where: { id: place }, data: { lastError: 'all sources failed', lastRunAt: new Date(), lastOkAt: new Date(Date.now() - 2 * 3_600_000) } });
    const failing = await health.checkOrbit({ force: true });
    check('H5', 'an address unread for an hour on every source is reported', failing.opened.join() === 'reads' && (await answer()).body.ok === false, failing);
    await prisma.cryptoScanState.update({ where: { id: place }, data: { lastError: null, lastOkAt: new Date() } });
    check('H6', 'and the all-clear when it reads again', (await health.checkOrbit({ force: true })).closed.join() === 'reads');
    check('H7', 'the state is read the same way everywhere', health.workerState(new Date(Date.now() - 39 * 60_000)) === 'ok' && health.workerState(new Date(Date.now() - 41 * 60_000)) === 'late' && health.workerState(null) === 'never');
    await prisma.cryptoScanState.deleteMany({ where: { OR: [{ id: 'worker' }, { id: { startsWith: 'alert:' } }] } });

    console.log('\nETH, BNB and POL themselves');
    const N = evmAddress();
    const coins = { eth: ['ETH', 'ERC20'], bsc: ['BNB', 'BEP20'], polygon: ['POL', 'Polygon'] } as const;
    const nativeWallet: Record<string, string> = {};
    for (const net of ['eth', 'bsc', 'polygon'] as const) {
      nativeWallet[net] = (await prisma.wallet.create({ data: { accountId: account.id, coin: coins[net][0], network: coins[net][1], address: N } })).id;
    }
    const askNative = async (net: 'eth' | 'bsc' | 'polygon') => {
      const o = await newOrder();
      const quote = await engine.openSession(o.nonce, nativeWallet[net]);
      if (quote.state !== 'open') throw new Error(`No ${net} quote: ${quote.state}`);
      return { o, quote, units: toUnits(quote.amount, 18) };
    };
    const older = (id: string, minutes: number) => prisma.cryptoPaymentSession.updateMany({ where: { orderId: id }, data: { createdAt: new Date(Date.now() - minutes * 60_000) } });
    const give = (net: 'eth' | 'bsc' | 'polygon', units: bigint, over: Partial<Evm> = {}) => send(net, N, units, { token: NATIVE, ...over });
    for (const [id, net, base] of [['N1', 'eth', '0.0125'], ['N2', 'bsc', '0.05'], ['N3', 'polygon', '50']] as const) {
      const n = await askNative(net);
      const l = give(net, n.units, { block: headOf(net) - 1 });
      await round();
      const seen = (await sessionOf(n.o.id)).status;
      l.block = headOf(net) - 400;
      await round();
      const near = Number(n.quote.amount) - Number(base);
      check(id, `${coins[net][0]}: about ${base} asked, found without a transaction ID, paid after its confirmations`, near > 0 && near <= 0.1 && seen === 'DETECTED' && (await status(n.o.id)) === 'PAID', [n.quote.amount, seen, await status(n.o.id)]);
    }

    const n4 = await askNative('polygon');
    give('polygon', n4.units, { block: headOf('polygon') - 5, ok: false });
    moves.push({ net: 'polygon', who: N, units: n4.units, block: headOf('polygon') - 3, sent: 0 });
    await round();
    check('N4', 'a failed transfer, or money no transaction names, pays nothing and invents nothing', (await status(n4.o.id)) === 'PENDING' && (await prisma.cryptoTransfer.count({ where: { to: N, network: 'polygon' } })) === 1);

    const n5 = await askNative('polygon');
    give('polygon', n5.units, { block: headOf('polygon') - 12 });
    moves.push({ net: 'polygon', who: N, units: -n5.units, block: headOf('polygon') - 11, sent: 1 });
    await round();
    check('N5', 'found even when the merchant spent the same amount a block later', (await sessionOf(n5.o.id)).status !== 'OPEN');

    const n6 = await askNative('eth');
    await older(n6.o.id, 180);
    await prisma.cryptoScanState.deleteMany({ where: { id: `eth:${N}` } });
    give('eth', n6.units, { block: headOf('eth') - 600 });
    asked.length = 0;
    await round();
    check('N6', 'two hours old: read from a node that remembers, not one that forgot', (await status(n6.o.id)) === 'PAID' && !asked.includes('ethereum-rpc.publicnode.com eth_getBalance') && asked.includes('gateway.tenderly.co eth_getBalance'));

    const n7 = await askNative('bsc');
    await older(n7.o.id, 60);
    await prisma.cryptoScanState.deleteMany({ where: { id: `bsc:${N}` } });
    for (let i = 0; i < 40; i += 1) give('bsc', 10n ** 15n + BigInt(i), { block: headOf('bsc') - 7_000 + i * 150 });
    give('bsc', n7.units, { block: headOf('bsc') - 400 });
    await round();
    const busy = (await sessionOf(n7.o.id)).status;
    for (let i = 0; i < 8 && (await status(n7.o.id)) !== 'PAID'; i += 1) await round();
    check('N7', 'a busy address takes several looks, and nothing is missed', busy === 'OPEN' && (await status(n7.o.id)) === 'PAID' && (await prisma.cryptoTransfer.count({ where: { to: N, network: 'bsc' } })) === 42, [busy, await status(n7.o.id), await prisma.cryptoTransfer.count({ where: { to: N, network: 'bsc' } })]);

    const n8 = await askNative('eth');
    down.add('gateway.tenderly.co').add('cloudflare-eth.com').add('eth.drpc.org').add('ethereum-rpc.publicnode.com');
    const dark = await round();
    down.clear();
    forgetProviderHealth();
    give('eth', n8.units, { block: headOf('eth') - 20 });
    await older(n8.o.id, 10);
    await round();
    check('N8', 'with every source down nothing is guessed, and it is found afterwards', dark.errors > 0 && (await status(n8.o.id)) === 'PAID');

    console.log('\nConfirmations by size');
    const bySize = (finality: string) =>
      prisma.notificationSettings.update({ where: { accountId: account.id }, data: { chainVerify: { enabled: true, mode: 'auto', watch: true, finality } } });
    // Worth so much, with so many blocks on top of the payment, on Bitcoin. Orders are repriced before the quote.
    const sized = async (net: 'btc' | 'bsc', amountCents: number, currency = 'USD') => {
      await fresh();
      const o = await newOrder();
      await prisma.order.update({ where: { id: o.id }, data: { amountCents, currency } });
      const q = await open(o.nonce, net);
      return { o, q };
    };
    await bySize('size');
    const f1 = await sized('bsc', 2_500);
    const sent1 = send('bsc', A.evm, f1.q.units, { block: headOf('bsc') - 2 });
    await round();
    const few = await engine.pokeOrder(f1.o.id);
    sent1.block = headOf('bsc') - 6;
    await round();
    check('F1', 'a $25 order needs 5 on BNB Chain instead of 10', few.state === 'detected' && few.required === 5 && (await status(f1.o.id)) === 'PAID', few);
    const f2 = await sized('btc', 1_200_000);
    const big = pay(A.btc, f2.q.units, { depth: 5 });
    await round();
    const five = await engine.pokeOrder(f2.o.id);
    const waitingAt5 = await status(f2.o.id);
    big.depth = 6;
    await round();
    check('F2', 'a $12,000 order waits for 6 on Bitcoin, and the buyer is told', five.state === 'detected' && five.confirmations === 5 && five.required === 6 && waitingAt5 === 'AWAITING_VERIFICATION' && (await status(f2.o.id)) === 'PAID', [five, waitingAt5, await status(f2.o.id)]);
    // A third of it is too little to match by itself, so the merchant matches it.
    const f4 = await sized('btc', 1_200_000);
    const third = pay(A.btc, f4.q.units / 3n, { depth: 2 });
    await round();
    const loose = await prisma.cryptoTransfer.findFirstOrThrow({ where: { accountId: account.id, txid: third.id } });
    const tooSoon = await screen.assignPayment(account.id, loose.id, f4.o.id, 'test');
    third.depth = 6;
    const enoughNow = await screen.assignPayment(account.id, loose.id, f4.o.id, 'test');
    check('F4', 'matched by hand, a large order still waits for its confirmations', Boolean(tooSoon.error?.includes('2 of 6')) && Boolean(enoughNow.ref) && (await status(f4.o.id)) === 'PAID', [tooSoon, enoughNow]);
    await bySize('fixed');
    const f3 = await sized('btc', 1_200_000);
    pay(A.btc, f3.q.units, { depth: 1 });
    await round();
    check('F3', 'with the setting off, size changes nothing', (await status(f3.o.id)) === 'PAID');

    console.log('\nThe operator');
    const platform = await import('../src/lib/platform');
    const { setPaused } = await import('../src/lib/orbit/pause');
    const g1 = await askNative('polygon');
    await setPaused('polygon', true, 'op', 'sources down');
    const g2 = await engine.openSession((await newOrder()).nonce, nativeWallet.polygon);
    const g3 = await engine.openSession((await newOrder()).nonce, nativeWallet.bsc);
    check('G1', 'a paused network gives no new exact amount; the others do', g2.state === 'unavailable' && g3.state === 'open', [g2, g3]);
    const stillOpen = await engine.openSession(g1.o.nonce, nativeWallet.polygon);
    give('polygon', g1.units, { block: headOf('polygon') - 35 });
    await older(g1.o.id, 5);
    await prisma.cryptoScanState.deleteMany({ where: { id: `polygon:${N}` } });
    await round();
    check('G2', 'an amount shown before the pause is still shown, found and paid', stillOpen.state === 'open' && (await status(g1.o.id)) === 'PAID', [stillOpen, await status(g1.o.id)]);
    const view = await platform.platformOverview();
    const poly = view.networks.find((x) => x.id === 'polygon');
    check('G3', 'the overview shows the pause, why, and what was paid', poly?.pause?.reason === 'sources down' && poly.paid > 0 && view.storesWatching > 0 && view.health.failingReads === 0, poly);
    check('G4', 'pausing twice, or a network that does not exist, changes nothing', !(await setPaused('polygon', true, 'op', 'x')) && !(await setPaused('doge', true, 'op', 'x')));
    await setPaused('polygon', false, 'op');
    check('G5', 'resumed, it quotes again', (await engine.openSession((await newOrder()).nonce, nativeWallet.polygon)).state === 'open');
    const shop = (await platform.platformStores({ query: `chains-${RUN}`, page: 1, perPage: 50 })).rows;
    check('G6', 'the store list counts this store and shows no buyer', shop.length === 1 && shop[0].watching && shop[0].paid > 5 && !JSON.stringify(shop).includes('@'), shop);
  } finally {
    await prisma.order.deleteMany({ where: { accountId: account.id } });
    await prisma.product.deleteMany({ where: { accountId: account.id } });
    await prisma.account.deleteMany({ where: { id: account.id } });
    await prisma.cryptoScanState.deleteMany({ where: { OR: Object.values(A).map((a) => ({ id: { endsWith: a } })) } });
    check('Z1', 'the suite cleaned up after itself', (await prisma.cryptoTransfer.count({ where: { accountId: account.id } })) === 0);
    await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed.length} failed`);
  for (const f of failed) console.log(`  - ${f}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
