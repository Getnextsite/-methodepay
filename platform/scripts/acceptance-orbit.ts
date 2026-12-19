/**
 * Acceptance suite for ORBIT phase 1: payout addresses, provider failover,
 * one transaction per order, and orders paid exactly once.
 *
 *   npm run seed               (once, on a local database)
 *   npm run acceptance:orbit
 *
 * Uses the real code and a local database. The blockchain is replaced by
 * answers held in this file, so nothing leaves the machine. Refuses any
 * database that is not on this machine, and removes what it created.
 */
import './acceptance/server-only.cjs';
import { randomBytes } from 'node:crypto';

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

// ---------------------------------------------------------------- a pretend Ethereum
const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const FAKE = '0x00000000000000000000000000000000000fa4e0';
type FakeTx = { to: string; units: bigint; contract?: string };
const chain = new Map<string, FakeTx>();
const mode: Record<string, 'ok' | 'down' | 'behind'> = { 'ethereum-rpc.publicnode.com': 'ok', 'eth.drpc.org': 'ok' };
const asked: string[] = [];
const hex = (n: number | bigint) => `0x${n.toString(16)}`;
const HEAD = 20_000_000;

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const host = new URL(String(input)).host;
  if (!(host in mode)) throw new Error(`The suite must not reach ${host}`);
  asked.push(host);
  if (mode[host] === 'down') return new Response('unavailable', { status: 503 });
  const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: [string] };
  const tx = mode[host] === 'behind' ? undefined : chain.get(params[0]);
  const topic = (a: string) => `0x${a.replace(/^0x/, '').toLowerCase().padStart(64, '0')}`;
  const result =
    method === 'eth_blockNumber'
      ? hex(HEAD)
      : method === 'eth_getBlockByNumber'
        ? { timestamp: hex(Math.floor(Date.now() / 1000)) }
        : !tx
          ? null
          : method === 'eth_getTransactionByHash'
            ? { to: tx.contract ?? USDT, value: '0x0' }
            : {
                status: '0x1',
                blockNumber: hex(HEAD - 50),
                logs: [
                  {
                    address: tx.contract ?? USDT,
                    topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', topic(USDT), topic(tx.to)],
                    data: hex(tx.units),
                  },
                ],
              };
  return Response.json({ jsonrpc: '2.0', id: 1, result });
}) as typeof fetch;

async function main() {
  const { prisma } = await import('../src/lib/db');
  const { getAddress } = await import('ethers');
  const orbit = await import('../src/lib/orbit/addresses');
  const { loadMerchantContext } = await import('../src/lib/gateway/context');
  const { firstPerNetwork, byNetworkOrder } = await import('../src/lib/crypto-catalog');
  const { forgetProviderHealth } = await import('../src/lib/orbit/providers');
  const { checkOrderOnChain } = await import('../src/lib/chain/reconcile');
  const { createOrder, markPaid, markRefunded } = await import('../src/lib/orders');

  const RUN = randomBytes(4).toString('hex');
  const account = await prisma.account.create({ data: { name: `Orbit ${RUN}`, slug: `orbit-${RUN}`, planTier: 'PROFESSIONAL' } });
  const other = await prisma.account.create({ data: { name: `Other ${RUN}`, slug: `orbit-other-${RUN}`, planTier: 'PROFESSIONAL' } });
  const owner = await prisma.user.findFirstOrThrow({ where: { email: 'owner@example.com' } });
  await prisma.membership.create({ data: { accountId: account.id, userId: owner.id, role: 'OWNER' } });
  const actor = { accountId: account.id, email: `admin-${RUN}@example.com` };
  const stranger = { accountId: other.id, email: 'stranger@example.com' };
  const addr = () => getAddress(`0x${randomBytes(20).toString('hex')}`);
  const wallets = () => prisma.wallet.findMany({ where: { accountId: account.id }, orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }] });
  const refused = (p: Promise<unknown>) => p.then(() => '', (e) => (e instanceof orbit.AddressError ? e.message : `CRASH ${e}`));
  const shown = async (coin: string) =>
    byNetworkOrder(coin, firstPerNetwork(coin, (await loadMerchantContext(account.id)).wallets.filter((w) => w.coin === coin)));

  try {
    console.log('\nPayout addresses');
    const [a1, a2, a3] = [addr(), addr(), addr()];
    await orbit.addAddresses(actor, 'USDT', [{ network: 'ERC20', address: a1 }], 'Main');
    const second = await orbit.addAddresses(actor, 'USDT', [{ network: 'ERC20', address: a2 }]);
    check('A1', 'a second address on the same network is kept, on standby', second.standby === 1 && (await wallets()).length === 2);
    check('A2', 'buyers still see the first one only', (await shown('USDT')).map((w) => w.address).join() === a1);
    const again = await orbit.addAddresses(actor, 'USDT', [{ network: 'ERC20', address: a1.toLowerCase() }]);
    check('A3', 'the same address in other capitals is not saved twice', again.added === 0 && (await wallets()).length === 2);
    const w2 = (await wallets()).find((w) => w.address === a2)!;
    await orbit.makeAddressFirst(actor, w2.id);
    check('A4', '“Use this one” changes what buyers see', (await shown('USDT'))[0].address === a2);
    await orbit.setAddressShown(actor, w2.id, false);
    check('A5', 'hiding it falls back to the next address', (await shown('USDT'))[0].address === a1);
    const half = await refused(
      orbit.addAddresses(actor, 'USDC', [
        { network: 'ERC20', address: a3 },
        { network: 'TRC20', address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u' },
      ]),
    );
    check('A6', 'one mistyped address saves nothing', /typing mistake/.test(half) && (await prisma.wallet.count({ where: { accountId: account.id, coin: 'USDC' } })) === 0, half);
    await orbit.addAddresses(actor, 'USDT', [{ network: 'TRC20', address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }]);
    await orbit.preferNetwork(actor, 'USDT', 'ERC20');
    check('A7', 'the preferred network is offered first', (await shown('USDT')).map((w) => w.network).join() === 'ERC20,TRC20');
    for (const [id, name, act] of [
      ['A8', 'remove', () => orbit.removeAddress(stranger, w2.id)],
      ['A9', 'edit', () => orbit.editAddress(stranger, w2.id, { address: a3, label: '', qrImageUrl: null })],
      ['A10', 'reorder', () => orbit.makeAddressFirst(stranger, w2.id)],
    ] as const) {
      check(id, `another store cannot ${name} it`, /no longer exists/.test(await refused(act())));
    }
    const many = await Promise.all(Array.from({ length: 14 }, () => refused(orbit.addAddresses(actor, 'ETH', [{ network: 'ERC20', address: addr() }]))));
    const eth = await prisma.wallet.findMany({ where: { accountId: account.id, coin: 'ETH' } });
    check('A11', 'the limit holds even for simultaneous saves', eth.length === orbit.ADDRESS_LIMITS.perNetwork && many.filter(Boolean).length === 4, eth.length);
    check('A12', 'each got its own place in the queue', new Set(eth.map((w) => w.priority)).size === eth.length);
    const log = await prisma.auditLog.findMany({ where: { accountId: account.id } });
    check('A13', 'every change is in the log with who made it', log.length >= 16 && log.every((l) => l.actor === actor.email), log.length);

    console.log('\nChanging an address while orders are open');
    const product = await prisma.product.create({ data: { accountId: account.id, name: 'Orbit test', slug: `orbit-${RUN}`, priceCents: 1000, currency: 'USD', active: true, manageStock: true, stock: 100 } });
    const newOrder = async (txid?: string) => {
      const o = await createOrder({ accountId: account.id, product, buyerName: 'Amina', buyerEmail: `b-${randomBytes(3).toString('hex')}@example.com`, paymentMethod: 'crypto' });
      return prisma.order.update({ where: { id: o.id }, data: { paymentMethod: 'crypto', status: 'AWAITING_VERIFICATION', paymentReference: txid ?? null } });
    };
    const pay = (to: string, usd: number, contract?: string) => {
      const id = `0x${randomBytes(32).toString('hex')}`;
      chain.set(id, { to, units: BigInt(usd * 1_000_000), contract });
      return id;
    };
    const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
    const w1 = (await wallets()).find((w) => w.address === a1)!;
    const early = await newOrder(pay(a1, 10));
    await orbit.editAddress(actor, w1.id, { address: a3, label: 'New', qrImageUrl: null });
    check('B1', 'buyers see the new address', (await shown('USDT'))[0].address === a3);
    await checkOrderOnChain(early.id);
    check('B2', 'an order placed before the change is still paid by the old address', (await status(early.id)) === 'PAID');
    const late = await newOrder(pay(a1, 10));
    const r = await checkOrderOnChain(late.id);
    check('B3', 'an order placed after it is not', r?.status === 'wrong_recipient', r);
    await orbit.addAddresses(actor, 'USDT', [{ network: 'ERC20', address: a1 }]);
    const back = (await wallets()).filter((w) => w.address === a1);
    check('B4', 'a removed address can come back, once', back.length === 1 && back[0].retiredAt === null);

    const liveUsdt = async () => (await wallets()).filter((w) => w.coin === 'USDT' && !w.retiredAt).map((w) => w.network + w.address).sort();
    const beforeWizard = await liveUsdt();
    const spare = addr();
    await refused(orbit.replaceAddresses(actor, [{ coin: 'USDT', network: 'ERC20', address: spare }, { coin: 'USDC', network: 'TRC20', address: 'wrong' }]));
    check('B5', 'the setup wizard saves nothing when one row is wrong', (await liveUsdt()).join() === beforeWizard.join());
    await orbit.replaceAddresses(actor, [{ coin: 'USDT', network: 'ERC20', address: a3 }]);
    const afterWizard = await liveUsdt();
    check('B6', 'it replaces the networks it lists and leaves the others alone', afterWizard.filter((x) => x.startsWith('ERC20')).join().includes(a3) && afterWizard.some((x) => x.startsWith('TRC20')), afterWizard);

    console.log('\nVerification');
    const fake = await newOrder(pay(a3, 10, FAKE));
    check('V1', 'a fake token called USDT pays nothing', (await checkOrderOnChain(fake.id))?.status === 'wrong_recipient');
    forgetProviderHealth();
    mode['ethereum-rpc.publicnode.com'] = 'down';
    const viaBackup = await newOrder(pay(a3, 10));
    await checkOrderOnChain(viaBackup.id);
    check('V2', 'with the first source down, the backup confirms the payment', (await status(viaBackup.id)) === 'PAID');
    asked.length = 0;
    await checkOrderOnChain((await newOrder(pay(a3, 10))).id);
    check('V3', 'a source that failed is not asked first again', asked[0] === 'eth.drpc.org', asked);
    mode['eth.drpc.org'] = 'down';
    const none = await newOrder(pay(a3, 10));
    check('V4', 'with every source down, nothing is confirmed and it is retried', (await checkOrderOnChain(none.id))?.status === 'error' && (await status(none.id)) === 'AWAITING_VERIFICATION');
    mode['eth.drpc.org'] = 'ok';
    mode['ethereum-rpc.publicnode.com'] = 'behind';
    forgetProviderHealth();
    const lag = await newOrder(pay(a3, 10));
    await checkOrderOnChain(lag.id);
    check('V5', 'a source that is behind does not hide a real payment', (await status(lag.id)) === 'PAID');
    mode['ethereum-rpc.publicnode.com'] = 'ok';

    console.log('\nOne transaction, one order');
    const shared = pay(a3, 10);
    const rivals = await Promise.all(Array.from({ length: 6 }, (_, i) => newOrder(i % 2 ? shared : shared.slice(2).toUpperCase())));
    await Promise.all(rivals.map((o) => checkOrderOnChain(o.id)));
    const states = await Promise.all(rivals.map((o) => status(o.id)));
    check('O1', 'six orders with one transaction at the same moment: one is paid', states.filter((s) => s === 'PAID').length === 1, states);
    const winner = rivals[states.indexOf('PAID')];
    check('O2', 'the claim names the paid order', (await prisma.cryptoTxClaim.findFirst({ where: { txid: shared.slice(2) } }))?.orderId === winner.id);
    await prisma.notificationSettings.update({ where: { accountId: account.id }, data: { chainVerify: { enabled: true, mode: 'review' } } });
    const one = pay(a3, 10);
    const [x, y] = [await newOrder(one), await newOrder(one)];
    const review = await Promise.all([checkOrderOnChain(x.id), checkOrderOnChain(y.id)]);
    check('O3', 'in review mode only one is shown as verified', review.filter((v) => v?.status === 'verified').length === 1, review.map((v) => v?.status));

    console.log('\nPaid and refunded once');
    const before = (await prisma.product.findUniqueOrThrow({ where: { id: product.id } }));
    const o = await newOrder();
    const results = await Promise.all(Array.from({ length: 8 }, () => markPaid(o.id, { actor: 'test' })));
    const stock = async () => ((await prisma.product.findUniqueOrThrow({ where: { id: product.id } }))).stock;
    const events = (type: string) => prisma.orderEvent.count({ where: { orderId: o.id, type } });
    check('P1', 'eight confirmations at once: one takes effect', results.filter((v) => !v.alreadyPaid).length === 1 && (await events('paid')) === 1, results);
    check('P2', 'stock goes down by one', (await stock()) === before.stock - 1, [before.stock, await stock()]);
    await Promise.all(Array.from({ length: 5 }, () => markRefunded(o.id, { notify: false })));
    check('P3', 'five refunds at once: one takes effect, stock back once', (await events('refunded')) === 1 && (await stock()) === before.stock);
  } finally {
    const ids = { accountId: { in: [account.id, other.id] } };
    await prisma.order.deleteMany({ where: ids });
    await prisma.product.deleteMany({ where: ids });
    await prisma.account.deleteMany({ where: { id: { in: [account.id, other.id] } } });
    check('Z1', 'the suite cleaned up after itself', (await prisma.auditLog.count({ where: ids })) + (await prisma.wallet.count({ where: ids })) === 0);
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
