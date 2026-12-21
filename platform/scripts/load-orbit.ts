/**
 * Load test for ORBIT: many buyers at once, many stores at once.
 *
 *   npm run load:orbit [quotes|full|busy|stores|pages]
 *
 * Uses the real engine and a local database. The blockchains are answers held
 * here, each LATENCY_MS late, as public nodes are. So it measures MethodePay's
 * own limits, not those of the public sources: how many questions each source
 * gets is counted and printed, to compare with what they allow.
 *
 * Refuses any database that is not on this machine, and removes what it created.
 */
import './acceptance/server-only.cjs';
import { randomBytes } from 'node:crypto';
import { getAddress } from 'ethers';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
if (!LOCAL.has(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) {
  console.error('Refusing to run: DATABASE_URL must point at a local database (it writes test orders).');
  process.exit(1);
}
process.env.SMTP_HOST = '';

const LATENCY_MS = 300;
/** What the worker waits between two rounds while payments are expected. */
const PAUSE_MS = 20_000;
const only = process.argv[2];

let failed = 0;
function check(id: string, name: string, ok: boolean, measured: string) {
  if (!ok) failed += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${id}  ${name}\n              ${measured}`);
}

// ---------------------------------------------------------------- pretend blockchains
type Net = 'eth' | 'bsc' | 'polygon' | 'btc' | 'ltc';
type Pay = { net: Net; id: string; to: string; token: string; units: bigint; at: number; final: boolean };
const pays: Pay[] = [];
const byId = new Map<string, Pay>();
const SECONDS = { eth: 12, bsc: 0.45, polygon: 1.5 } as const;
const START = Math.floor(Date.now() / 1000) - 100_000;
const TIP = 900_000;
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const hex = (n: number | bigint) => `0x${n.toString(16)}`;
const word = (a: string) => `0x${a.replace(/^0x/, '').toLowerCase().padStart(64, '0')}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const asked = new Map<string, number>();
const HOSTS: Record<string, Net> = {
  'ethereum-rpc.publicnode.com': 'eth', 'bsc-rpc.publicnode.com': 'bsc', 'polygon-bor-rpc.publicnode.com': 'polygon', 'mempool.space': 'btc', 'litecoinspace.org': 'ltc',
};

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const json = (x: unknown) => Response.json(x);
  if (/coinbase|kraken|coingecko|binance/.test(url.host)) {
    const p = /BTC|XBT|bitcoin/.test(url.search) ? 50_000 : /LTC|litecoin/.test(url.search) ? 80 : 1;
    if (url.host.includes('coinbase')) return json({ data: { rates: { USD: String(p) } } });
    if (url.host.includes('kraken')) return json({ result: { X: { c: [String(p)] } } });
    if (url.host.includes('coingecko')) return json({ bitcoin: { usd: p }, litecoin: { usd: p }, tether: { usd: p } });
    return json({ price: String(p) });
  }
  const net = HOSTS[url.host];
  if (!net) throw new Error(`The load test must not reach ${url.host}`);
  asked.set(net, (asked.get(net) ?? 0) + 1);
  await sleep(LATENCY_MS);

  if (net === 'btc' || net === 'ltc') {
    const shape = (t: Pay) => ({
      txid: t.id,
      status: t.final ? { confirmed: true, block_height: TIP - 10, block_time: Math.floor(t.at / 1000) } : { confirmed: false },
      vin: [{ prevout: { scriptpubkey_address: 'someone' } }],
      vout: [{ scriptpubkey_address: t.to, value: Number(t.units) }],
    });
    if (url.pathname.endsWith('/blocks/tip/height')) return new Response(String(TIP));
    const one = /\/tx\/([0-9a-f]{64})$/.exec(url.pathname);
    if (one) {
      const t = byId.get(one[1]);
      return t ? json(shape(t)) : new Response('no', { status: 404 });
    }
    const [, address, after] = /\/address\/([^/]+)\/txs(?:\/chain\/(\w+))?$/.exec(url.pathname)!;
    const all = pays.filter((t) => t.net === net && t.to === address).sort((a, b) => b.at - a.at);
    const from = after ? all.findIndex((t) => t.id === after) + 1 : 0;
    return json(all.slice(from, from + 25).map(shape));
  }

  const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: any[] };
  const ok = (result: unknown) => json({ jsonrpc: '2.0', id: 1, result });
  const blockOf = (ms: number) => Math.floor((ms / 1000 - START) / SECONDS[net]);
  const head = blockOf(Date.now());
  // Only the final check asks this way: far enough ahead that a payment marked final is.
  const FAR = head + 500;
  if (method === 'eth_blockNumber') return ok(hex(FAR));
  if (method === 'eth_getBlockByNumber') {
    const n = params[0] === 'latest' ? head : Number(params[0]);
    return ok({ number: hex(n), timestamp: hex(Math.floor(START + n * SECONDS[net])) });
  }
  if (method === 'eth_getLogs') {
    const [f] = params;
    return ok(
      pays
        .filter((t) => t.net === net && f.topics[2].includes(word(t.to)) && blockOf(t.at) >= Number(f.fromBlock) && blockOf(t.at) <= Number(f.toBlock))
        .map((t) => ({ address: t.token, topics: [TRANSFER, word('1'), word(t.to)], data: word(t.units.toString(16)), blockNumber: hex(blockOf(t.at)), transactionHash: `0x${t.id}` })),
    );
  }
  const t = byId.get(String(params[0]).replace(/^0x/, ''));
  if (!t) return ok(null);
  if (method === 'eth_getTransactionByHash') return ok({ to: t.token, value: '0x0' });
  return ok({ status: '0x1', blockNumber: hex(t.final ? blockOf(t.at) : FAR), logs: [{ address: t.token, topics: [TRANSFER, word('1'), word(t.to)], data: word(t.units.toString(16)) }] });
}) as typeof fetch;

const percentile = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0;
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Work through a list, `width` at a time. */
async function pool<T, R>(list: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await work(list[i]); } }));
  return out;
}

async function main() {
  const { prisma } = await import('../src/lib/db');
  const { createOrder } = await import('../src/lib/orders');
  const engine = await import('../src/lib/orbit/engine');
  const { provisionAccountDefaults } = await import('../src/lib/gateway/context');
  const { toUnits } = await import('../src/lib/orbit/units');
  const { orbitNetwork } = await import('../src/lib/orbit/registry');
  const RUN = randomBytes(4).toString('hex');
  const accounts: string[] = [];
  let made = 0;
  const LABEL = { eth: ['USDT', 'ERC20'], bsc: ['USDT', 'BEP20'], polygon: ['USDT', 'Polygon'], btc: ['BTC', 'Bitcoin'], ltc: ['LTC', 'Litecoin'] } as const;

  const store = async (net: Net) => {
    const n = (made += 1);
    const account = await prisma.account.create({ data: { name: `Load ${RUN} ${n}`, slug: `load-${RUN}-${n}`, planTier: 'PROFESSIONAL' } });
    accounts.push(account.id);
    await provisionAccountDefaults(account.id, 'Load');
    await prisma.notificationSettings.update({ where: { accountId: account.id }, data: { chainVerify: { enabled: true, mode: 'auto', watch: true } } });
    const product = await prisma.product.create({ data: { accountId: account.id, name: 'Load', slug: `load-${RUN}-${n}`, priceCents: 2500, currency: 'USD', active: true } });
    // The stand-ins only compare addresses; ones that look right for the network are enough.
    const address = net === 'btc' ? `bc1q${randomBytes(19).toString('hex')}` : net === 'ltc' ? `ltc1q${randomBytes(19).toString('hex')}` : getAddress(`0x${randomBytes(20).toString('hex')}`);
    const wallet = await prisma.wallet.create({ data: { accountId: account.id, coin: LABEL[net][0], network: LABEL[net][1], address } });
    return { net, account, product, wallet, address };
  };
  type Store = Awaited<ReturnType<typeof store>>;
  const order = async (s: Store) => {
    const o = await createOrder({ accountId: s.account.id, product: s.product, buyerName: 'Load', buyerEmail: `b-${randomBytes(4).toString('hex')}@example.com`, paymentMethod: 'crypto' });
    await prisma.order.update({ where: { id: o.id }, data: { paymentMethod: 'crypto' } });
    return o;
  };
  const quote = async (s: Store, nonce: string) => {
    const start = Date.now();
    try {
      const q = await engine.openSession(nonce, s.wallet.id);
      return { ms: Date.now() - start, amount: q.state === 'open' ? q.amount : null, error: q.state === 'open' ? null : q.state };
    } catch (e) {
      return { ms: Date.now() - start, amount: null, error: (e as { code?: string }).code ?? (e as Error).message.slice(0, 60) };
    }
  };
  const pay = (s: Store, amount: string, final = true): Pay => {
    const net = orbitNetwork(s.net);
    const token = net.tokens.find((t) => t.coin === 'USDT');
    const p: Pay = { net: s.net, id: randomBytes(32).toString('hex'), to: s.address, token: token?.address ?? '', units: toUnits(amount, token?.decimals ?? net.native.decimals), at: Date.now(), final };
    pays.push(p);
    byId.set(p.id, p);
    return p;
  };
  /** Rounds as the worker runs them; the pause between two is counted, not slept. */
  const rounds = async (done: () => Promise<boolean>, max: number) => {
    let clock = 0;
    let n = 0;
    const took: number[] = [];
    while (n < max) {
      const start = Date.now();
      const { nextMs } = await engine.tick();
      took.push(Date.now() - start);
      clock += Date.now() - start;
      n += 1;
      if (await done()) return { ok: true, clock, n, took };
      clock += nextMs;
      for (const s of await prisma.cryptoScanState.findMany({ where: { lastRunAt: { not: null } } })) {
        await prisma.cryptoScanState.update({ where: { id: s.id }, data: { lastRunAt: new Date(s.lastRunAt!.getTime() - nextMs) } });
      }
    }
    return { ok: false, clock, n, took };
  };
  const paid = (accountId: string) => prisma.order.count({ where: { accountId, status: 'PAID' } });
  /** Nobody else's leftovers in the next part. */
  const finish = () => prisma.cryptoPaymentSession.updateMany({ where: { accountId: { in: accounts }, status: { in: ['OPEN', 'DETECTED'] } }, data: { status: 'EXPIRED', slot: null } });
  const run = async (name: string, title: string, work: () => Promise<void>) => {
    if (only && only !== name) return;
    console.log(`\n${title}`);
    asked.clear();
    const start = Date.now();
    await work();
    await finish();
    const total = (Date.now() - start) / 1000;
    if (asked.size) console.log(`              asked: ${[...asked].map(([k, v]) => `${k} ${v} (${(v / total).toFixed(1)}/s)`).join(', ')}`);
  };

  try {
    await run('quotes', '200 buyers choose crypto in the same store at the same moment', async () => {
      const s = await store('bsc');
      const orders = await pool(Array.from({ length: 200 }), 8, () => order(s));
      const got = await pool(orders, 200, (o) => quote(s, o.nonce));
      const amounts = got.filter((g) => g.amount).map((g) => g.amount);
      const errors = got.filter((g) => g.error).map((g) => g.error);
      check('L1', 'every buyer gets an amount, and no two the same', amounts.length === 200 && new Set(amounts).size === 200,
        `${amounts.length} of 200, half within ${sec(percentile(got.map((g) => g.ms), 0.5))}, slowest ${sec(Math.max(...got.map((g) => g.ms)))}${errors.length ? `, errors: ${[...new Set(errors)].join(', ')}` : ''}`);
    });

    await run('full', 'One Bitcoin address, one price, all day: 300 different amounts exist', async () => {
      const s = await store('btc');
      const orders = await pool(Array.from({ length: 300 }), 8, () => order(s));
      const got = await pool(orders, 4, (o) => quote(s, o.nonce));
      const amounts = got.filter((g) => g.amount).map((g) => g.amount);
      check('L2', 'all 300 can be used before a buyer is sent to the transaction ID', new Set(amounts).size === 300, `${amounts.length} of 300`);
    });

    await run('busy', 'One store, 150 payments: 90 confirmed, then 60 newer ones still waiting for their blocks', async () => {
      const s = await store('bsc');
      const orders = await pool(Array.from({ length: 150 }), 8, () => order(s));
      const got = await pool(orders, 4, (o) => quote(s, o.nonce));
      got.forEach((g, i) => g.amount && pay(s, g.amount, i < 90));
      const r = await rounds(async () => (await paid(s.account.id)) >= 90, 6);
      const lines = await prisma.cryptoLedgerEntry.findMany({ where: { accountId: s.account.id }, select: { orderId: true, txid: true } });
      check('L3', 'the 90 are paid although 60 newer ones wait', r.ok, `${await paid(s.account.id)} of 90 paid after ${r.n} rounds, ${sec(r.clock)}; rounds took ${r.took.map(sec).join(', ')}`);
      const right = await prisma.order.findMany({ where: { accountId: s.account.id, status: 'PAID' }, select: { id: true } });
      check('L4', 'each payment counted once, for its own order', lines.length === right.length && new Set(lines.map((l) => l.orderId)).size === lines.length && new Set(lines.map((l) => l.txid)).size === lines.length, `${lines.length} ledger lines, ${right.length} paid orders`);
    });

    await run('stores', '60 stores on 5 networks, one payment each at the same moment', async () => {
      const nets: Net[] = ['eth', 'bsc', 'polygon', 'btc', 'ltc'];
      const stores = await pool(Array.from({ length: 60 }, (_, i) => nets[i % 5]), 8, store);
      for (const g of await pool(stores, 8, async (s) => ({ s, q: await quote(s, (await order(s)).nonce) }))) if (g.q.amount) pay(g.s, g.q.amount);
      const ids = stores.map((s) => s.account.id);
      const count = () => prisma.order.count({ where: { accountId: { in: ids }, status: 'PAID' } });
      const r = await rounds(async () => (await count()) === 60, 8);
      check('L5', 'all paid within a minute, though nobody has the page open', r.ok && r.clock <= 60_000, `${await count()} of 60 after ${r.n} rounds, ${sec(r.clock)}; rounds took ${r.took.map(sec).join(', ')}`);
    });

    await run('pages', '100 buyers in 20 stores keep the payment page open, and pay', async () => {
      const stores = await pool(Array.from({ length: 20 }, (_, i) => (['bsc', 'polygon'] as Net[])[i % 2]), 8, store);
      const buyers = await pool(Array.from({ length: 100 }, (_, i) => stores[i % 20]), 8, async (s) => {
        const o = await order(s);
        return { s, o, q: await quote(s, o.nonce) };
      });
      const times: number[] = [];
      const poll = () => pool(buyers, 100, async (b) => { const start = Date.now(); const v = await engine.pokeOrder(b.o.id).catch((e) => ({ state: `error ${e.code ?? e.message}` })); times.push(Date.now() - start); return v.state; });
      const first = await poll();
      const before = [...asked.values()].reduce((a, b) => a + b, 0);
      for (const b of buyers) if (b.q.amount) pay(b.s, b.q.amount);
      const ids = stores.map((s) => s.account.id);
      let n = 0;
      let count = 0;
      while (n < 6 && count < 100) {
        await prisma.cryptoScanState.updateMany({ where: { lastRunAt: { not: null } }, data: { lastRunAt: new Date(Date.now() - PAUSE_MS) } });
        await poll();
        n += 1;
        count = await prisma.order.count({ where: { accountId: { in: ids }, status: 'PAID' } });
      }
      const errors = first.filter((s) => String(s).startsWith('error'));
      check('L6', 'all paid from the pages alone, without the worker', count === 100 && !errors.length, `${count} of 100 after ${n} looks; half answered within ${sec(percentile(times, 0.5))}, 95% within ${sec(percentile(times, 0.95))}${errors.length ? `, ${errors.length} errors: ${errors[0]}` : ''}`);
      check('L7', 'five buyers at one address cause one reading of it, not five', before <= 20 * 5, `${before} questions for 20 addresses in the first look`);
    });
  } finally {
    for (const id of accounts) await prisma.account.delete({ where: { id } }).catch((e) => console.error('cleanup', e.message.slice(0, 200)));
    await prisma.cryptoScanState.deleteMany({ where: { OR: [...new Set(pays.map((p) => p.to))].map((a) => ({ id: { endsWith: `:${a}` } })) } });
    await prisma.$disconnect();
  }
  console.log(failed ? `\n${failed} limits not met` : '\nevery limit met');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
