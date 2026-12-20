/**
 * Acceptance suite for ORBIT phase 2: TRON payments found without the buyer
 * reporting them.
 *
 *   npm run seed               (once, on a local database)
 *   npm run acceptance:tron
 *
 * Uses the real engine and a local database. TRON and the price feeds are
 * replaced by answers held in this file, so nothing leaves the machine.
 * Refuses any database that is not on this machine, and removes what it created.
 */
import './acceptance/server-only.cjs';
import { createHash, randomBytes } from 'node:crypto';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
if (!LOCAL.has(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) {
  console.error('Refusing to run: DATABASE_URL must point at a local database (it writes test orders).');
  process.exit(1);
}
process.env.SMTP_HOST = '';
process.env.TRONGRID_API_KEY = 'test'; // Skips the pause between reads.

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

// ---------------------------------------------------------------- a pretend TRON
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58check(body: Buffer): string {
  const sha = (b: Buffer) => createHash('sha256').update(b).digest();
  let n = BigInt(`0x${Buffer.concat([body, sha(sha(body)).subarray(0, 4)]).toString('hex')}`);
  let out = '';
  for (; n > 0n; n /= 58n) out = B58[Number(n % 58n)] + out;
  return out;
}
function tronHex(address: string): string {
  let n = 0n;
  for (const c of address) n = n * 58n + BigInt(B58.indexOf(c));
  return n.toString(16).padStart(50, '0').slice(0, 42);
}
const newAddress = () => base58check(Buffer.concat([Buffer.from([0x41]), randomBytes(20)]));

type Tx = { id: string; coin: 'USDT' | 'TRX' | 'FAKE'; to: string; units: bigint; time: number; depth: number; ok: boolean; gone?: boolean };
const chain: Tx[] = [];
const FAKE = newAddress();
const HEAD = 90_000_000;
let historyDown = false;
let trxUsd = 0.25;
let prices: 'ok' | 'one' | 'disagree' = 'ok';
let historyReads = 0;

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const json = (x: unknown) => Response.json(x);
  if (/coinbase|kraken|coingecko|binance/.test(url.host)) {
    const coin = /TRX|tron/.test(url.search) ? 'TRX' : 'USDT';
    const p = coin === 'TRX' ? trxUsd : 1.0004;
    if (url.host.includes('coinbase')) return json({ data: { rates: { USD: String(p) } } });
    if (prices === 'one') return new Response('no', { status: 503 });
    const q = prices === 'disagree' ? p * 1.4 : p;
    if (url.host.includes('kraken')) return prices === 'disagree' ? new Response('no', { status: 503 }) : json({ result: { X: { c: [String(q)] } } });
    if (url.host.includes('coingecko')) return json({ tron: { usd: q }, tether: { usd: q } });
    return prices === 'disagree' ? new Response('no', { status: 503 }) : json({ price: String(q) });
  }
  if (url.host !== 'api.trongrid.io' && url.host !== 'tron-rpc.publicnode.com') throw new Error(`The suite must not reach ${url.host}`);

  const history = /^\/v1\/accounts\/([^/]+)\/transactions(\/trc20)?$/.exec(url.pathname);
  if (history) {
    historyReads += 1;
    if (historyDown) return new Response('busy', { status: 503 });
    const since = Number(url.searchParams.get('min_timestamp'));
    const rows = chain.filter((t) => t.to === history[1] && t.time >= since && !t.gone && (history[2] ? t.coin !== 'TRX' : t.coin === 'TRX')).sort((a, b) => a.time - b.time);
    return json({
      data: rows.map((t) =>
        history[2]
          ? { transaction_id: t.id, type: 'Transfer', from: USDT, to: t.to, value: String(t.units), block_timestamp: t.time, token_info: { symbol: 'USDT', address: t.coin === 'FAKE' ? FAKE : USDT, decimals: 6 } }
          : { txID: t.id, block_timestamp: t.time, ret: [{ contractRet: t.ok ? 'SUCCESS' : 'REVERT' }], raw_data: { contract: [{ type: 'TransferContract', parameter: { value: { amount: Number(t.units), owner_address: tronHex(USDT), to_address: tronHex(t.to) } } }] } },
      ),
      meta: {},
    });
  }
  if (url.pathname === '/wallet/getnowblock') return json({ block_header: { raw_data: { number: HEAD } } });
  const { value } = JSON.parse(String(init?.body)) as { value: string };
  const t = chain.find((x) => x.id === value && !x.gone);
  if (!t) return json({});
  if (url.pathname.endsWith('gettransactionbyid')) {
    return json({
      txID: t.id,
      ret: [{ contractRet: t.ok ? 'SUCCESS' : 'REVERT' }],
      raw_data: { contract: [t.coin === 'TRX' ? { type: 'TransferContract', parameter: { value: { amount: Number(t.units), to_address: tronHex(t.to) } } } : { type: 'TriggerSmartContract' }] },
    });
  }
  const topic = (a: string) => tronHex(a).slice(2).padStart(64, '0');
  return json({
    blockNumber: HEAD - t.depth + 1,
    blockTimeStamp: t.time,
    receipt: { result: t.ok ? 'SUCCESS' : 'REVERT' },
    log: t.coin === 'TRX' ? [] : [{ address: tronHex(t.coin === 'FAKE' ? FAKE : USDT).slice(2), topics: ['ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', topic(USDT), topic(t.to)], data: t.units.toString(16).padStart(64, '0') }],
  });
}) as typeof fetch;

const send = (to: string, units: bigint, over: Partial<Tx> = {}): Tx => {
  const t: Tx = { id: randomBytes(32).toString('hex'), coin: 'USDT', to, units, time: Date.now(), depth: 25, ok: true, ...over };
  chain.push(t);
  return t;
};

async function main() {
  const { prisma } = await import('../src/lib/db');
  const engine = await import('../src/lib/orbit/engine');
  /** A round after the pause between two looks has passed. */
  const round = async () => {
    await prisma.cryptoScanState.updateMany({ where: { id: { startsWith: 'tron:' }, lastRunAt: { gt: new Date(Date.now() - 60_000) } }, data: { lastRunAt: new Date(Date.now() - 60_000) } });
    return engine.tick();
  };
  const { addAddresses, makeAddressFirst } = await import('../src/lib/orbit/addresses');
  const { toUnits } = await import('../src/lib/orbit/units');
  const { createOrder, markPaid } = await import('../src/lib/orders');
  const { checkOrderOnChain } = await import('../src/lib/chain/reconcile');
  const { forgetProviderHealth } = await import('../src/lib/orbit/providers');

  const RUN = randomBytes(4).toString('hex');
  const account = await prisma.account.create({ data: { name: `Tron ${RUN}`, slug: `tron-${RUN}`, planTier: 'PROFESSIONAL' } });
  const other = await prisma.account.create({ data: { name: `Other ${RUN}`, slug: `tron-other-${RUN}`, planTier: 'PROFESSIONAL' } });
  const actor = { accountId: account.id, email: `admin-${RUN}@example.com` };
  const product = await prisma.product.create({ data: { accountId: account.id, name: 'Tron test', slug: `tron-${RUN}`, priceCents: 2500, currency: 'USD', active: true } });
  const settings = (chainVerify: object) =>
    prisma.notificationSettings.upsert({ where: { accountId: account.id }, create: { accountId: account.id, chainVerify }, update: { chainVerify } });

  const A = newAddress();
  await addAddresses(actor, 'USDT', [{ network: 'TRC20', address: A }]);
  const T = newAddress();
  await addAddresses(actor, 'TRX', [{ network: 'TRON', address: T }]);
  const wallet = async (coin: string) => (await prisma.wallet.findFirstOrThrow({ where: { accountId: account.id, coin, active: true, retiredAt: null }, orderBy: { priority: 'asc' } })).id;
  const newOrder = async () => {
    const o = await createOrder({ accountId: account.id, product, buyerName: 'Amina', buyerEmail: `b-${randomBytes(3).toString('hex')}@example.com`, paymentMethod: 'crypto' });
    return prisma.order.update({ where: { id: o.id }, data: { paymentMethod: 'crypto' } });
  };
  const open = async (nonce: string, coin = 'USDT') => {
    const q = await engine.openSession(nonce, await wallet(coin));
    if (q.state !== 'open') throw new Error(`No quote: ${q.state}`);
    return { ...q, units: toUnits(q.amount, 6) };
  };
  const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
  const sessionOf = (orderId: string) => prisma.cryptoPaymentSession.findFirstOrThrow({ where: { orderId }, orderBy: { createdAt: 'desc' } });
  const age = (orderId: string, minutes: number) =>
    prisma.cryptoPaymentSession.updateMany({ where: { orderId }, data: { createdAt: new Date(Date.now() - minutes * 60_000), expiresAt: new Date(Date.now() - (minutes - 20) * 60_000) } })
      .then(() => prisma.order.update({ where: { id: orderId }, data: { createdAt: new Date(Date.now() - minutes * 60_000) } }));

  try {
    console.log('\nQuotes');
    const off = await newOrder();
    check('Q1', 'nothing changes until the store switches it on', (await engine.openSession(off.nonce, await wallet('USDT'))).state === 'unavailable');
    await settings({ enabled: true, mode: 'auto', watch: true });
    const o1 = await newOrder();
    const q1 = await open(o1.nonce);
    check('Q2', '$25 is quoted as 25 USDT and at most 0.10 more', q1.units > 25_000_000n && q1.units <= 25_100_000n && q1.address === A, q1.amount);
    check('Q3', 'asking again gives the same quote', (await open(o1.nonce)).amount === q1.amount);
    const crowd = await Promise.all(Array.from({ length: 40 }, async () => open((await newOrder()).nonce)));
    check('Q4', '40 buyers of the same product get 40 different amounts', new Set([q1, ...crowd].map((q) => q.amount)).size === 41);
    prices = 'one';
    trxUsd = 0.26;
    check('Q5', 'one price source alone locks nothing', (await engine.openSession(o1.nonce, await wallet('TRX'))).state === 'unavailable');
    prices = 'disagree';
    check('Q6', 'nor do two that disagree', (await engine.openSession(o1.nonce, await wallet('TRX'))).state === 'unavailable');
    prices = 'ok';
    trxUsd = 0.25;
    const foreign = await prisma.wallet.create({ data: { accountId: other.id, coin: 'USDT', network: 'TRC20', address: newAddress() } });
    check('Q7', "another store's address cannot be used", (await engine.openSession(o1.nonce, foreign.id)).state === 'unavailable');

    const twice = await newOrder();
    const tabs = await Promise.all(Array.from({ length: 6 }, () => open(twice.nonce)));
    check('Q8', 'six tabs opened at once show the same amount', new Set(tabs.map((q) => q.amount)).size === 1 && (await prisma.cryptoPaymentSession.count({ where: { orderId: twice.id } })) === 1);

    console.log('\nFinding payments');
    const t1 = send(A, q1.units, { depth: 3 });
    await round();
    check('F1', 'a payment is seen without the buyer reporting it', (await sessionOf(o1.id)).status === 'DETECTED' && (await status(o1.id)) === 'AWAITING_VERIFICATION');
    check('F0', 'while a payment confirms, the worker comes back in 20 seconds', (await round()).nextMs === 20_000);
    const view = await engine.pokeOrder(o1.id);
    check('F2', 'the buyer is told, with the confirmations so far', view.state === 'detected' && view.confirmations === 3 && view.required === 19, view);
    check('F3', 'it is not paid before the network confirms it', (await status(o1.id)) !== 'PAID');
    t1.depth = 25;
    await round();
    check('F4', 'then it is paid', (await status(o1.id)) === 'PAID' && (await sessionOf(o1.id)).status === 'CONFIRMED');
    const ledger = await prisma.cryptoLedgerEntry.findMany({ where: { orderId: o1.id } });
    check('F5', 'and written to the ledger once, to the last digit', ledger.length === 1 && ledger[0].units.toFixed(0) === String(q1.units));
    await round();
    check('F6', 'another round changes nothing', (await prisma.cryptoLedgerEntry.count({ where: { orderId: o1.id } })) === 1 && (await prisma.orderEvent.count({ where: { orderId: o1.id, type: 'paid' } })) === 1);

    const o2 = await newOrder();
    const q2 = await open(o2.nonce, 'TRX');
    trxUsd = 0.2;
    send(T, q2.units, { coin: 'TRX' });
    await round();
    check('F7', 'TRX is found too, at the locked rate after the price fell 20%', (await status(o2.id)) === 'PAID', q2.amount);
    trxUsd = 0.25;

    const o3 = await newOrder();
    const q3 = await open(o3.nonce);
    send(A, q3.units);
    await Promise.all([round(), round(), engine.pokeOrder(o3.id), engine.pokeOrder(o3.id)]);
    await round();
    check('F8', 'two workers and two page views at once: paid once', (await status(o3.id)) === 'PAID' && (await prisma.orderEvent.count({ where: { orderId: o3.id, type: 'paid' } })) === 1 && (await prisma.cryptoLedgerEntry.count({ where: { orderId: o3.id } })) === 1);

    const o4 = await newOrder();
    const q4 = await open(o4.nonce);
    const B = newAddress();
    await addAddresses(actor, 'USDT', [{ network: 'TRC20', address: B }]);
    await makeAddressFirst(actor, (await prisma.wallet.findFirstOrThrow({ where: { accountId: account.id, address: B } })).id);
    check('F9', 'an open quote keeps its address after the store changes it', (await open(o4.nonce)).address === A);
    check('F10', 'a new buyer gets the new address', (await open((await newOrder()).nonce)).address === B);
    send(A, q4.units);
    await round();
    check('F11', 'and the payment to the old one still counts', (await status(o4.id)) === 'PAID');

    console.log('\nOutages');
    const o5 = await newOrder();
    const q5 = await open(o5.nonce);
    send(B, q5.units);
    historyDown = true;
    const bad = await round();
    check('R1', 'when TronGrid is down nothing is lost or guessed', bad.errors > 0 && (await sessionOf(o5.id)).status === 'OPEN');
    historyDown = false;
    forgetProviderHealth();
    await round();
    check('R2', 'it is found once TronGrid is back', (await status(o5.id)) === 'PAID');
    const o6 = await newOrder();
    const q6 = await open(o6.nonce);
    const t6 = send(B, q6.units, { depth: 2 });
    await round();
    t6.gone = true;
    await round();
    check('R3', 'a transaction the network drops pays nothing', (await status(o6.id)) === 'AWAITING_VERIFICATION');
    const before = historyReads;
    await engine.pokeOrder((await prisma.cryptoPaymentSession.findFirstOrThrow({ where: { accountId: account.id, status: 'OPEN', address: B } })).orderId);
    await engine.pokeOrder((await prisma.cryptoPaymentSession.findFirstOrThrow({ where: { accountId: account.id, status: 'OPEN', address: B } })).orderId);
    check('R4', 'many open pages do not read the chain more often', historyReads === before, historyReads - before);

    console.log('\nNever guessed');
    const o7 = await newOrder();
    const q7 = await open(o7.nonce);
    const off1 = send(B, q7.units - 1_000_000n);
    send(B, q7.units, { coin: 'FAKE' });
    send(B, q7.units, { time: Date.now() - 3 * 3_600_000 });
    send(B, 1n);
    await round();
    check('N1', 'a wrong amount, a fake USDT and an older payment do not pay it', (await status(o7.id)) === 'PENDING');
    const list = await engine.paymentsToCheck(account.id);
    check('N2', 'the wrong amount is listed for the merchant; dust is not', list.items.length === 1 && list.items[0].url.endsWith(off1.id), list.items);
    check('N3', 'another store does not see it, nor can it clear it', (await engine.paymentsToCheck(other.id)).items.length === 0 && !(await engine.dismissPayment(other.id, 'unmatched', list.items[0].id)));

    const thief = await newOrder();
    send(B, q7.units);
    await prisma.order.update({ where: { id: thief.id }, data: { paymentReference: chain[chain.length - 1].id, status: 'AWAITING_VERIFICATION' } });
    const stolen = await checkOrderOnChain(thief.id);
    check('N4', "pasting another buyer's transaction ID does not work", stolen?.status === 'failed' && (await status(thief.id)) !== 'PAID', stolen);
    await round();
    check('N5', 'the buyer it belongs to is paid', (await status(o7.id)) === 'PAID');

    const o8 = await newOrder();
    const q8 = await open(o8.nonce);
    await markPaid(o8.id, { actor: 'test' });
    send(B, q8.units);
    await prisma.cryptoScanState.updateMany({ where: { id: `tron:${B}` }, data: { lastRunAt: null } });
    await round();
    check('N6', 'a payment for an order already paid goes to the merchant', (await sessionOf(o8.id)).status === 'REVIEW' && (await engine.paymentsToCheck(account.id)).items.some((i) => i.order?.id === o8.id));

    const o9 = await newOrder();
    const [u9, x9] = [await open(o9.nonce), await open(o9.nonce, 'TRX')];
    send(B, u9.units, { depth: 2 });
    send(T, x9.units, { coin: 'TRX', depth: 2 });
    await round();
    const both = await prisma.cryptoPaymentSession.findMany({ where: { orderId: o9.id } });
    check('N7', 'paid in two coins: one counts, the other goes to the merchant', both.map((s) => s.status).sort().join() === 'DETECTED,REVIEW', both.map((s) => s.status));

    console.log('\nLate payments');
    const l1 = await newOrder();
    const lq1 = await open(l1.nonce);
    await age(l1.id, 120);
    send(B, lq1.units);
    await round();
    check('L1', 'two hours late in USDT, still worth the price: paid', (await status(l1.id)) === 'PAID');
    const l2 = await newOrder();
    const lq2 = await open(l2.nonce, 'TRX');
    await age(l2.id, 120);
    trxUsd = 0.2;
    send(T, lq2.units, { coin: 'TRX' });
    const reads = historyReads;
    await round();
    check('L4', 'an address with only old quotes is read every half hour, not every round', (await sessionOf(l2.id)).status === 'OPEN' && historyReads > reads);
    await prisma.cryptoScanState.updateMany({ where: { id: `tron:${T}` }, data: { lastRunAt: new Date(Date.now() - 31 * 60_000) } });
    await round();
    check('L2', 'two hours late in TRX after a 20% fall: the merchant decides', (await sessionOf(l2.id)).status === 'REVIEW' && (await status(l2.id)) !== 'PAID');
    const l3 = await newOrder();
    await open(l3.nonce);
    await prisma.cryptoPaymentSession.updateMany({ where: { orderId: l3.id }, data: { watchUntil: new Date(Date.now() - 1000) } });
    await round();
    const s3 = await sessionOf(l3.id);
    check('L3', 'after a day the quote closes and its amount is free again', s3.status === 'EXPIRED' && s3.slot === null);

    await prisma.cryptoPaymentSession.updateMany({ where: { accountId: account.id }, data: { expiresAt: new Date(Date.now() - 3_600_000) } });
    await prisma.cryptoPaymentSession.updateMany({ where: { accountId: account.id, status: 'DETECTED' }, data: { status: 'CLOSED' } });
    check('L5', 'with nothing expected, the worker comes back in half an hour', (await round()).nextMs === 1_800_000);

    console.log('\nReview mode');
    await settings({ enabled: true, mode: 'review', watch: true });
    const r1 = await newOrder();
    const rq1 = await open(r1.nonce);
    send(B, rq1.units);
    await round();
    check('M1', 'it is verified but left for the merchant to confirm', (await status(r1.id)) === 'AWAITING_VERIFICATION' && (await sessionOf(r1.id)).status === 'CONFIRMED');
  } finally {
    const ids = { accountId: { in: [account.id, other.id] } };
    await prisma.order.deleteMany({ where: ids });
    await prisma.product.deleteMany({ where: ids });
    await prisma.account.deleteMany({ where: { id: { in: [account.id, other.id] } } });
    await prisma.cryptoScanState.deleteMany({ where: { id: { startsWith: 'tron:' } } });
    check('Z1', 'the suite cleaned up after itself', (await prisma.cryptoTransfer.count({ where: ids })) + (await prisma.cryptoLedgerEntry.count({ where: ids })) === 0);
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
