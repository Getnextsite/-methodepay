/**
 * A payment link filled in on the website: what is refused, and that a new
 * store ends up with a link a buyer can really pay.
 * Run against a throwaway local database: npm run acceptance:first-link
 */
import './acceptance/server-only.cjs';
import { prisma } from '../src/lib/db';
import { openFirstLink } from '../src/lib/first-link';
import { provisionAccountDefaults } from '../src/lib/gateway/context';
import { readLinkDraft } from '../src/lib/link-draft';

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
  check('link with no way to be paid yet read', read({ method: 'any', to: undefined }).draft?.to === null);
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

  const coin = await store(`first-coin-${suffix}`);
  await openFirstLink(coin, read({ method: 'crypto', coin: 'BTC-Bitcoin', to: BTC }).draft!);
  const wallet = await prisma.wallet.findFirst({ where: { accountId: coin.accountId, active: true } });
  const coinMethod = await prisma.paymentMethodConfig.findUniqueOrThrow({ where: { accountId_key: { accountId: coin.accountId, key: 'crypto' } } });
  check('crypto on with the address', coinMethod.enabled && wallet?.address === BTC && wallet.network === 'Bitcoin');
  check('other store untouched', (await prisma.wallet.count({ where: { accountId: chat.accountId } })) === 0);

  await prisma.account.deleteMany({ where: { id: { in: [chat.accountId, coin.accountId, none.accountId] } } });
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
