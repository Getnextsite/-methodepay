/**
 * Acceptance suite for ORBIT phase 3: payments found on Bitcoin, Litecoin,
 * Ethereum, BNB Chain and Polygon. What all networks share is covered by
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
import { createHash, randomBytes } from 'node:crypto';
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

type Utxo = { id: string; to: string; from: string; units: bigint; depth: number; time: number; gone?: boolean };
const utxos: Utxo[] = [];
const UTXO_TIP = 900_000;

type Evm = { net: string; id: string; token: string; to: string; units: bigint; block: number; ok: boolean };
const logs: Evm[] = [];
const SECONDS: Record<string, number> = { eth: 12, bsc: 0.45, polygon: 1.5 };
const START = Math.floor(Date.now() / 1000) - 100_000;
const headOf = (net: string) => Math.floor((Date.now() / 1000 - START) / SECONDS[net]);
const HOSTS: Record<string, string> = {
  'ethereum-rpc.publicnode.com': 'eth', 'eth.drpc.org': 'eth',
  'bsc-rpc.publicnode.com': 'bsc', 'bsc-dataseed.bnbchain.org': 'bsc',
  'polygon-bor-rpc.publicnode.com': 'polygon', 'polygon.drpc.org': 'polygon',
};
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
  if (/coinbase|kraken|coingecko|binance/.test(url.host)) {
    const p = /BTC|XBT|bitcoin/.test(url.search) ? btcUsd : /LTC|litecoin/.test(url.search) ? 80 : 1;
    if (url.host.includes('coinbase')) return json({ data: { rates: { USD: String(p) } } });
    if (url.host.includes('kraken')) return json({ result: { X: { c: [String(p)] } } });
    if (url.host.includes('coingecko')) return json({ bitcoin: { usd: p }, litecoin: { usd: p }, tether: { usd: p }, 'usd-coin': { usd: p } });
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

  const net = HOSTS[url.host];
  if (!net) throw new Error(`The suite must not reach ${url.host}`);
  const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: any[] };
  asked.push(`${url.host} ${method}`);
  const ok = (result: unknown) => json({ jsonrpc: '2.0', id: 1, result });
  const head = headOf(net);
  if (method === 'eth_blockNumber') return ok(hex(head));
  if (method === 'eth_getBlockByNumber') {
    const n = params[0] === 'latest' ? head : Number(params[0]);
    return ok({ number: hex(n), timestamp: hex(Math.floor(START + n * SECONDS[net])) });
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
  if (method === 'eth_getTransactionByHash') return ok({ to: t.token, value: '0x0' });
  return ok({ status: t.ok ? '0x1' : '0x0', blockNumber: hex(t.block), logs: t.ok ? [{ address: t.token, topics: [TRANSFER, word('1'), word(t.to)], data: word(t.units.toString(16)) }] : [] });
}) as typeof fetch;

const pay = (to: string, units: bigint, over: Partial<Utxo> = {}): Utxo => {
  const t: Utxo = { id: randomBytes(32).toString('hex'), to, from: btcAddress(), units, depth: 0, time: Date.now(), ...over };
  utxos.push(t);
  return t;
};

async function main() {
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

  const A = { btc: btcAddress(), ltc: ltcAddress(), evm: evmAddress() };
  await addAddresses(actor, 'BTC', [{ network: 'Bitcoin', address: A.btc }]);
  await addAddresses(actor, 'LTC', [{ network: 'Litecoin', address: A.ltc }]);
  // One address on three networks, as wallets such as MetaMask give it.
  await addAddresses(actor, 'USDT', [{ network: 'ERC20', address: A.evm }, { network: 'BEP20', address: A.evm }, { network: 'Polygon', address: A.evm }]);

  const { chainOf } = await import('../src/lib/chain/networks');
  const wallets = await prisma.wallet.findMany({ where: { accountId: account.id } });
  const walletOn = (net: string) => wallets.find((w) => chainOf(w.coin, w.network) === net)!.id;
  const newOrder = async () => {
    const o = await createOrder({ accountId: account.id, product, buyerName: 'Amina', buyerEmail: `b-${randomBytes(3).toString('hex')}@example.com`, paymentMethod: 'crypto' });
    return prisma.order.update({ where: { id: o.id }, data: { paymentMethod: 'crypto' } });
  };
  const open = async (nonce: string, net: string) => {
    const q = await engine.openSession(nonce, walletOn(net));
    if (q.state !== 'open') throw new Error(`No quote on ${net}: ${q.state}`);
    const decimals = net === 'btc' || net === 'ltc' ? 8 : tokenOf(net as 'eth', 'USDT').decimals;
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

    down.add('ethereum-rpc.publicnode.com');
    asked.length = 0;
    await round();
    check('E7', 'the second source takes over, within its smaller limit', (await sessionOf(owner.id)).status === 'DETECTED' && asked.includes('eth.drpc.org eth_getLogs'));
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
    down.add('ethereum-rpc.publicnode.com').add('eth.drpc.org');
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

    console.log('\nNot promised');
    const native = await prisma.wallet.create({ data: { accountId: account.id, coin: 'ETH', network: 'ERC20', address: A.evm } });
    check('X1', 'ETH itself still asks for the transaction ID', (await engine.openSession((await newOrder()).nonce, native.id)).state === 'unavailable');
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
