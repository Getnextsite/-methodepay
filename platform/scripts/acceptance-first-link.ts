/**
 * A payment link filled in on the website: what is refused, and that a new
 * store ends up with a link a buyer can really pay.
 * Run against a throwaway local database: npm run acceptance:first-link
 */
import './acceptance/server-only.cjs';
import { prisma } from '../src/lib/db';
import { encryptSecret } from '../src/lib/crypto';
import { openFirstLink } from '../src/lib/first-link';
import { provisionAccountDefaults } from '../src/lib/gateway/context';
import { readLinkDraft } from '../src/lib/link-draft';
import { readPlanChoice } from '../src/app/(auth)/signup/plan-choice';
import { GET as getPhoto } from '../src/app/api/images/[id]/route';
import { readCustomFields } from '../src/lib/checkout/custom-fields';
import { cleanHtml } from '../src/lib/html';
import { dropUnusedPhotos, readPhoto, saveProductPhoto } from '../src/lib/product-images';
import { DEMO_SECONDS, demoOf, knownMethods, openDemo, sealDemo } from '../src/lib/demo-link';
import { METHOD_DEFINITIONS } from '../src/lib/gateway/registry';
import { POST as makeDemo } from '../src/app/api/demo-link/route';

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing: DATABASE_URL is not a local database.');

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean) {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
}

const base = { title: 'Logo design', amount: '49.00', currency: 'USD', method: 'whatsapp', to: '+212 600 000 000' };
const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const read = (patch: object) => readLinkDraft(JSON.stringify({ ...base, ...patch }));

async function store(slug: string) {
  const account = await prisma.account.create({ data: { name: slug, slug, planTier: 'FREE', trialEndsAt: new Date(Date.now() + 14 * 86_400_000) } });
  await provisionAccountDefaults(account.id, slug);
  return { accountId: account.id, email: 'owner@example.com' };
}

async function main() {
  check('good WhatsApp link read', read({}).draft?.amountCents === 4900);
  check('comma amount read', read({ amount: '49,50' }).draft?.amountCents === 4950);
  check('yen has no cents', read({ amount: '500', currency: 'JPY' }).draft?.amountCents === 500);
  for (const [name, patch] of Object.entries({
    'zero amount': { amount: '0' },
    'negative amount': { amount: '-5' },
    'exponent amount': { amount: '1e9' },
    'huge amount': { amount: '99999999999' },
    'empty title': { title: '  ' },
    'unknown currency': { currency: 'XXX' },
    'unknown method': { method: 'stripe' },
    'short number': { to: '123' },
    'wrong address': { method: 'crypto', coin: 'BTC-Bitcoin', to: 'nope' },
    'no address': { method: 'crypto', coin: 'BTC-Bitcoin', to: '' },
    'unknown coin': { method: 'crypto', coin: 'DOGE', to: BTC },
  })) check(`${name} refused`, Boolean(read(patch).error));
  check('link with no way to be paid yet read', read({ method: 'any', to: undefined }).draft?.payout === null);
  check('a WhatsApp link still needs its number', Boolean(read({ to: undefined }).error));
  check('broken data refused', Boolean(readLinkDraft('{').error) && Boolean(readLinkDraft('null').error));

  const suffix = Date.now().toString(36);
  const chat = await store(`first-chat-${suffix}`);
  const chatLink = await prisma.paymentLink.findUniqueOrThrow({ where: { id: await openFirstLink(chat, read({}).draft!) }, include: { product: true } });
  const chatMethod = await prisma.paymentMethodConfig.findUniqueOrThrow({ where: { accountId_key: { accountId: chat.accountId, key: 'whatsapp' } } });
  check('link belongs to the new store', chatLink.accountId === chat.accountId && chatLink.product.accountId === chat.accountId);
  check('link has the amount and title', chatLink.amountCents === 4900 && chatLink.product.priceCents === 4900 && chatLink.title === 'Logo design');
  check('link stays open', !chatLink.singleUse && !chatLink.expiresAt && chatLink.product.active);
  check('WhatsApp on with the number', chatMethod.enabled && (chatMethod.config as { number?: string }).number === '212600000000');

  const profile = () => prisma.checkoutProfile.findUniqueOrThrow({ where: { accountId: chat.accountId } });
  const fresh = await profile();
  check('new store promises no refund', !fresh.guaranteeText && !(fresh.trustBadges as string[]).includes('money_back') && (fresh.trustBadges as string[]).includes('ssl'));
  await prisma.checkoutProfile.update({ where: { accountId: chat.accountId }, data: { guaranteeText: 'Seven days.', trustBadges: ['money_back'] } });
  await provisionAccountDefaults(chat.accountId, 'Again');
  const kept = await profile();
  check('a guarantee the store has is kept', kept.guaranteeText === 'Seven days.' && (kept.trustBadges as string[]).includes('money_back'));

  const none = await store(`first-none-${suffix}`);
  const before = await prisma.paymentMethodConfig.count({ where: { accountId: none.accountId, enabled: true } });
  const noneLink = await prisma.paymentLink.findUniqueOrThrow({ where: { id: await openFirstLink(none, read({ method: 'any', to: undefined }).draft!) } });
  check('a link without a way to be paid opens and switches nothing on', noneLink.amountCents === 4900 && (await prisma.paymentMethodConfig.count({ where: { accountId: none.accountId, enabled: true } })) === before);

  const some = await prisma.paymentLink.findUniqueOrThrow({ where: { id: await openFirstLink(none, read({ method: 'any', to: undefined, methods: ['op_venmo', 'crypto', 'made_up'] }).draft!) } });
  check('the link keeps the methods picked, and only real ones', [...some.methods].sort().join() === 'crypto,op_venmo');
  check('picking everything means all', knownMethods(METHOD_DEFINITIONS.map((d) => d.key)).length === 0);
  check('odd method names refused', Boolean(read({ method: 'any', methods: ['<b>'] }).error) && Boolean(read({ method: 'any', methods: Array(99).fill('crypto') }).error));

  // Everything set up on the website arrives in the new store.
  const full = await store(`first-full-${suffix}`);
  const USDC = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
  const setup = { title: 'Logo', amount: '49', currency: 'USD', methods: ['op_venmo', 'whatsapp', 'crypto', 'stripe', 'bc_paypal'], design: 'HERO', fields: ['phone', 'country'], coin: 'USDC-Polygon', address: USDC, whatsapp: '+212 600 000 000', email: 'Alerts@Example.com', telegram: '-100123456' };
  const readSetup = (patch: object) => readLinkDraft(JSON.stringify({ ...setup, ...patch }));
  await openFirstLink(full, readSetup({}).draft!);
  const [fullProfile, fullNote, fullWallet, fullRows] = await Promise.all([
    prisma.checkoutProfile.findUniqueOrThrow({ where: { accountId: full.accountId } }),
    prisma.notificationSettings.findUniqueOrThrow({ where: { accountId: full.accountId } }),
    prisma.wallet.findMany({ where: { accountId: full.accountId, active: true } }),
    prisma.paymentMethodConfig.findMany({ where: { accountId: full.accountId, enabled: true } }),
  ]);
  check('design and questions saved', fullProfile.design === 'HERO' && JSON.stringify(fullProfile.fieldVisibility) === '{"phone":"required","country":"required"}');
  check('email and Telegram alerts saved', fullNote.notifyEmails.join() === 'alerts@example.com' && fullNote.telegramChatId === '-100123456' && fullNote.confirmWhatsapp === '212600000000');
  check('payout address saved once', fullWallet.length === 1 && fullWallet[0].address.toLowerCase() === USDC.toLowerCase() && fullWallet[0].network === 'Polygon');
  check('only methods with their details are switched on', fullRows.map((r) => r.key).sort().join() === 'crypto,op_venmo,whatsapp');
  check('on-ramps pay the visitor’s address', (fullRows.find((r) => r.key === 'op_venmo')?.config as { wallet?: string }).wallet === USDC);
  for (const [name, patch] of Object.entries({ email: { email: 'nope' }, 'Telegram name': { telegram: '@me' }, design: { design: 'EVIL' }, question: { fields: ['password'] }, 'address for the coin': { coin: 'USDT-TRC20' }, 'WhatsApp number': { whatsapp: '12' } })) check(`wrong ${name} refused`, Boolean(readSetup(patch).error));
  check('setup is optional', !readSetup({ coin: undefined, address: '', whatsapp: '', email: '', telegram: '' }).error);

  // Product, look and form.
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const rich = {
    ...setup, optional: ['company', 'phone'], theme: 'light', accent: '#2563eb', heading: 'Order your logo', image: PNG,
    description: 'Three ideas\nTom & Co <script>alert(1)</script>',
    questions: [{ label: 'Name on the logo', type: 'text', required: true, options: [] }, { label: 'Size', type: 'radio', required: false, options: ['Small', 'Large'] }],
  };
  const readRich = (patch: object) => readLinkDraft(JSON.stringify({ ...rich, ...patch }));
  const shop = await store(`first-rich-${suffix}`);
  const richLink = await prisma.paymentLink.findUniqueOrThrow({ where: { id: await openFirstLink(shop, readRich({}).draft!) }, include: { product: true } });
  const richLook = await prisma.checkoutProfile.findUniqueOrThrow({ where: { accountId: shop.accountId } });
  const asked = readCustomFields(richLook.customFields);
  check('own questions saved', asked.length === 2 && asked[0].required && asked[1].options.join() === 'Small,Large' && asked[0].id !== asked[1].id);
  check('colours and heading saved', richLook.colorPrimary === '#2563eb' && richLook.colorCardBg === '#ffffff' && richLook.checkoutTitle === 'Order your logo');
  check('required wins over optional', JSON.stringify(Object.entries(richLook.fieldVisibility as object).sort()) === '[["company","optional"],["country","required"],["phone","required"]]');
  check('description shown as typed, code never runs', richLink.product.description === 'Three ideas<br>Tom &amp; Co &lt;script&gt;alert(1)&lt;/script&gt;' && !cleanHtml(richLink.product.description).includes('<script'));
  const photoId = richLink.product.imageUrl?.split('/api/images/')[1] ?? '';
  const photo = await getPhoto(new Request('https://pay.test/'), { params: Promise.resolve({ id: photoId }) });
  check('the photo is served back unchanged', photo.status === 200 && photo.headers.get('content-type') === 'image/png' && Buffer.from(await photo.arrayBuffer()).toString('base64') === PNG.split(',')[1]);
  check('a wrong photo address is not found', (await getPhoto(new Request('https://pay.test/'), { params: Promise.resolve({ id: 'nope' }) })).status === 404);
  await saveProductPhoto(richLink.productId, readPhoto(PNG)!);
  check('a new photo replaces the old one', (await prisma.productImage.count({ where: { productId: richLink.productId } })) === 1 && (await getPhoto(new Request('https://pay.test/'), { params: Promise.resolve({ id: photoId }) })).status === 404);
  await dropUnusedPhotos(richLink.productId, 'https://example.com/a.png');
  check('a photo no longer shown is removed', (await prisma.productImage.count({ where: { productId: richLink.productId } })) === 0);
  const fake = (mime: string, body: string | Buffer) => `data:${mime};base64,${Buffer.from(body).toString('base64')}`;
  check('files that are not photos are refused', !readPhoto(fake('image/png', '<svg onload=alert(1)>aaaaaaaa')) && !readPhoto(fake('image/jpeg', '%PDF-1.7 aaaaaaaaaa')) && !readPhoto('data:image/svg+xml;base64,PHN2Zz4=') && !readPhoto('https://example.com/a.png'));
  check('a photo that is too big is refused', !readPhoto(fake('image/jpeg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300_000)]))));
  for (const [name, patch] of Object.entries({ colour: { accent: 'red;}' }, background: { theme: 'x' }, photo: { image: 'javascript:alert(1)' }, 'question without choices': { questions: [{ label: 'Size', type: 'radio', options: [] }] }, 'question asked twice': { questions: [{ label: 'A', type: 'text' }, { label: 'a', type: 'text' }] }, 'question kind': { questions: [{ label: 'A', type: 'file' }] } })) check(`wrong ${name} refused`, Boolean(readRich(patch).error));

  // The plan picked on the pricing page.
  check('plan from the pricing page', JSON.stringify([readPlanChoice('professional', 'month'), readPlanChoice('starter', 'year'), readPlanChoice('free', 'month'), readPlanChoice('toString', ''), readPlanChoice(undefined, undefined)]) === '[{"tier":"PROFESSIONAL","interval":"month"},{"tier":"STARTER","interval":"year"},null,null,null]');

  // The short demo link.
  const now = Date.now();
  const demo = { ...demoOf(readSetup({}).draft!), methods: ['op_venmo'] };
  const { token } = sealDemo(demo, now);
  check('demo open at 44 s, closed at 45 s', DEMO_SECONDS === 45 && openDemo(token, now + 44_000)?.msLeft === 1000 && openDemo(token, now + 45_000)?.msLeft === 0 && openDemo(token, now + 9e9)?.msLeft === 0);
  const swap = (at: number) => token.slice(0, at) + (token[at] === 'A' ? 'B' : 'A') + token.slice(at + 1);
  check('a changed demo link does not open', [30, 60, token.length - 20].every((at) => openDemo(swap(at)) === null) && openDemo('x'.repeat(60)) === null);
  check('other sealed data is not a demo link', openDemo(Buffer.from(encryptSecret(JSON.stringify({ endsAt: now + 9e9 }))).toString('base64url')) === null);
  const orders = await prisma.order.count();
  const links = await prisma.paymentLink.count();
  const ask = async (body: unknown, ip = `198.51.100.${suffix.length}`) => {
    const res = await makeDemo(new Request('https://pay.test/api/demo-link', { method: 'POST', headers: { 'x-forwarded-for': ip }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
    return { status: res.status, body: (await res.json()) as { url?: string; error?: string; seconds?: number }, cors: res.headers.get('access-control-allow-origin') };
  };
  const good = await ask({ ...rich, image: '', photo: true, methods: ['crypto', 'op_venmo'] });
  const opened = openDemo(good.body.url?.split('/try/')[1] ?? '');
  check('the website gets a demo link', good.status === 200 && good.cors === '*' && good.body.seconds === 45 && opened?.link.methods.length === 2 && opened.link.design === 'HERO' && opened.link.fields.length === 2 && opened.msLeft > 40_000);
  const inside = Object.keys(opened?.link ?? {}).sort().join();
  check('a demo link carries no payout, alert or photo', inside === 'accent,amountCents,currency,description,design,fields,heading,methods,optional,photo,questions,theme,title');
  check('a demo too long for an address is refused', (await ask({ ...rich, image: '', description: '\u0639'.repeat(500), questions: Array.from({ length: 5 }, (_, i) => ({ label: `${i}${'\u0639'.repeat(100)}`, type: 'radio', options: Array.from({ length: 6 }, (_, k) => `${k}${'\u0639'.repeat(80)}`) })) })).status === 400);
  check('bad demo details refused', (await ask({ ...base, method: 'any', amount: '0' })).status === 400 && (await ask('{')).status === 400 && (await ask({ ...base, method: 'any', methods: ['made_up'] })).status === 400 && (await ask('x'.repeat(6000))).status === 400);
  check('a demo stores no link or order', (await prisma.paymentLink.count()) === links && (await prisma.order.count()) === orders);
  let limited = false;
  for (let i = 0; i < 40 && !limited; i += 1) limited = (await ask({ ...base, method: 'any' }, '198.51.100.77')).status === 429;
  check('too many demo links are stopped', limited);

  const coin = await store(`first-coin-${suffix}`);
  await openFirstLink(coin, read({ method: 'crypto', coin: 'BTC-Bitcoin', to: BTC }).draft!);
  const wallet = await prisma.wallet.findFirst({ where: { accountId: coin.accountId, active: true } });
  const coinMethod = await prisma.paymentMethodConfig.findUniqueOrThrow({ where: { accountId_key: { accountId: coin.accountId, key: 'crypto' } } });
  check('crypto on with the address', coinMethod.enabled && wallet?.address === BTC && wallet.network === 'Bitcoin');
  check('other store untouched', (await prisma.wallet.count({ where: { accountId: chat.accountId } })) === 0);

  await prisma.account.deleteMany({ where: { id: { in: [chat.accountId, coin.accountId, none.accountId, full.accountId, shop.accountId] } } });
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
