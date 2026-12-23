/**
 * Acceptance suite for ad tracking: what is stored, what leaves, and when.
 *
 *   npm run acceptance:ads
 *
 * Uses the real route and a local database. Nothing is sent to an ad network.
 */
import './acceptance/server-only.cjs';
import { randomBytes } from 'node:crypto';
import { prisma } from '../src/lib/db';
import { loadAds, paidRecently } from '../src/lib/ads/data';
import { adItem, clickParams, hasAds, parseAdForm, readAdSettings } from '../src/lib/ads/settings';

let passed = 0;
let failed = 0;
function check(id: string, name: string, ok: boolean, detail: unknown = '') {
  if (ok) passed++;
  else failed++;
  console.log(ok ? `  ok    ${id}  ${name}` : `  FAIL  ${id}  ${name}  ${JSON.stringify(detail)}`);
}

const GOOD = { metaId: ' 1234567890123456 ', tiktokId: 'c4abcdef1234567890gh', gaId: 'g-abc123def4', googleAds: 'AW-123456789/AbC-D_efG12', askConsent: false };

async function main() {
  if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) throw new Error('This suite only runs on a local database.');
  const { GET } = await import('../src/app/t/[account]/route');

  console.log('\nThe settings');
  const good = parseAdForm(GOOD);
  check('A1', 'ids are tidied and kept', !good.error && good.settings.metaId === '1234567890123456' && good.settings.tiktokId === 'C4ABCDEF1234567890GH' && good.settings.gaId === 'G-ABC123DEF4', good);
  const bad = [{ metaId: 'abc' }, { tiktokId: 'short' }, { gaId: 'UA-1234-5' }, { gaId: 'GTM-ABC1234' }, { googleAds: 'AW-123456789' }, { metaId: '123456789</script>' }];
  check('A2', 'a wrong id, a tag manager or code is refused', bad.every((b) => Boolean(parseAdForm(b).error)));
  check('A3', 'code already in the database is not used either', !hasAds(readAdSettings({ metaId: "1');alert(1)//", gaId: 'G-<script>', tiktokId: [], googleAds: {} })));
  check('A4', 'buyers are asked unless the store says otherwise', readAdSettings(null).askConsent && readAdSettings({}).askConsent && !good.settings.askConsent);
  check('A5', 'only ad tags are passed on from an address', clickParams('?from=secret-nonce&embed=1&email=a@b.c&fbclid=F1&utm_source=ig&coupon=X') === '?fbclid=F1&utm_source=ig');
  check('A6', "a payment link's title stays private", adItem({ id: 'p', name: 'Invoice for Amina', linkOnly: true }).itemName === 'Payment link' && adItem({ id: 'p', name: 'Shirt' }).itemName === 'Shirt');

  console.log('\nThe sealed page');
  const RUN = randomBytes(4).toString('hex');
  const account = await prisma.account.create({ data: { name: `Ads ${RUN}`, slug: `ads-${RUN}` } });
  const get = (slug: string) => GET(new Request(`https://pay.test/t/${slug}`), { params: Promise.resolve({ account: slug }) });
  try {
    check('B1', 'a store with no ad accounts has no such page', (await get(account.slug)).status === 404 && (await loadAds(account.id)) === null);
    await prisma.storeTracking.create({ data: { accountId: account.id, settings: good.settings } });
    const [one, two] = [await get(account.slug), await get(account.slug)];
    const csp = one.headers.get('content-security-policy') ?? '';
    check('B2', 'it has no origin of its own, even opened directly', /^sandbox allow-scripts;/.test(csp) && !csp.includes('allow-same-origin'), csp);
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    const html = await one.text();
    check('B3', 'only its own scripts start, with a new key each time', Boolean(nonce) && html.split(`nonce="${nonce}"`).length === 3 && html.split('<script').length === 3 && !(two.headers.get('content-security-policy') ?? '').includes(nonce!));
    check('B4', 'it holds the four ids and nothing about the store', html.includes('1234567890123456') && html.includes('AW-123456789/AbC-D_efG12') && !html.includes(account.id) && !html.includes(account.name));
    await prisma.account.update({ where: { id: account.id }, data: { suspendedAt: new Date() } });
    check('B5', 'a suspended store is not tracked', (await get(account.slug)).status === 404);

    const product = await prisma.product.create({ data: { accountId: account.id, name: 'Shirt', slug: 'shirt', priceCents: 2_000, currency: 'USD' } });
    const order = await prisma.order.create({ data: { accountId: account.id, productId: product.id, ref: `ADS-${RUN}`, nonce: randomBytes(24).toString('base64url'), buyerName: 'A', buyerEmail: 'a@example.com', amountCents: 2_000 } });
    check('B6', 'an unpaid order is not a sale', !(await paidRecently(order.id)));
    const event = await prisma.orderEvent.create({ data: { orderId: order.id, type: 'paid' } });
    check('B7', 'a sale just paid is', await paidRecently(order.id));
    await prisma.orderEvent.update({ where: { id: event.id }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
    check('B8', "last week's sale is not reported as today's", !(await paidRecently(order.id)));
    await prisma.order.delete({ where: { id: order.id } });
  } finally {
    await prisma.order.deleteMany({ where: { accountId: account.id } });
    await prisma.account.delete({ where: { id: account.id } }).catch(() => {});
  }
  check('B9', "deleting a store deletes its ad settings", (await prisma.storeTracking.count({ where: { accountId: account.id } })) === 0);

  console.log(`\n${passed} passed, ${failed} failed`);
}

main()
  .catch((e) => {
    console.error(e);
    failed++;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(failed ? 1 : 0);
  });
