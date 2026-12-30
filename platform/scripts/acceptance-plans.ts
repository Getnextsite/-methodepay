/**
 * Plans: a store without one shows a preview and cannot be paid, and a plan
 * bought in MethodePay's own store starts, extends, refunds and ends properly.
 * Run against a throwaway local database: npm run acceptance:plans
 */
import './acceptance/server-only.cjs';
import './acceptance/dead-mail.cjs';
import './acceptance/next-headers.cjs';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/db';
import { billingProvider, createPlanCheckout } from '../src/lib/billing';
import { loadMerchantContext, provisionAccountDefaults } from '../src/lib/gateway/context';
import { openFirstLink } from '../src/lib/first-link';
import { readLinkDraft } from '../src/lib/link-draft';
import { markPaid, markRefunded } from '../src/lib/orders';
import { addPeriod, plansOnSale, startPaidPlan, sweepStorePlans } from '../src/lib/plan-store';
import { previewMethods, takesPayments } from '../src/lib/receiving';
import { runRecovery } from '../src/lib/recovery';
import { POST as checkout } from '../src/app/api/checkout/route';

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing: DATABASE_URL is not a local database.');
for (const key of ['FREEMIUS_PRODUCT_ID', 'FREEMIUS_SECRET_KEY', 'PLATFORM_STRIPE_SECRET_KEY', 'PLAN_STORE_SLUG']) delete process.env[key];

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, seen?: unknown) {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(seen)}`}`);
}

const DAY = 86_400_000;
const run = Date.now().toString(36);
const accounts: string[] = [];
async function store(name: string, data: object = {}) {
  const user = await prisma.user.create({ data: { email: `${name}-${run}@example.com`, name, passwordHash: 'x' } });
  const account = await prisma.account.create({ data: { name, slug: `${name}-${run}`, planTier: 'FREE', memberships: { create: { userId: user.id, role: 'OWNER' } }, ...data } });
  await provisionAccountDefaults(account.id, name);
  accounts.push(account.id);
  return { accountId: account.id, email: user.email, slug: account.slug };
}
const draft = readLinkDraft(JSON.stringify({ title: 'Logo', amount: '49.00', currency: 'USD', method: 'whatsapp', to: '+212600000000' })).draft!;
const pay = async (productId: string, paymentMethod = 'whatsapp') => {
  const res = await checkout(new NextRequest('https://pay.test/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify({ productId, paymentMethod, buyerName: 'Demo Buyer', buyerEmail: 'buyer@example.com' }) }));
  return { status: res.status, body: (await res.json()) as { url?: string; error?: string } };
};
const account = (id: string) => prisma.account.findUniqueOrThrow({ where: { id } });
const sub = (id: string) => prisma.billingSubscription.findUnique({ where: { accountId: id } });
const days = (d?: Date | null) => (d ? (d.getTime() - Date.now()) / DAY : 0);

async function main() {
  const seller = await store('plans', { planTier: 'AGENCY' });
  await openFirstLink(seller, draft);
  const shop = await store('shop');
  const link = await prisma.paymentLink.findUniqueOrThrow({ where: { id: await openFirstLink(shop, draft) } });

  // Without a way to buy a plan, nothing is held back.
  check('open while no plan can be bought', billingProvider() === 'none' && takesPayments(await account(shop.accountId)));
  const before = await pay(link.productId);
  check('and a buyer can order', before.status === 200, before);

  process.env.PLAN_STORE_SLUG = seller.slug;
  check('plans on sale', billingProvider() === 'store');
  check('a store with no plan takes nothing', !takesPayments(await account(shop.accountId)));
  const orders = () => prisma.order.count({ where: { accountId: shop.accountId } });
  const had = await orders();
  for (const method of ['whatsapp', 'crypto', 'stripe', 'op_revolut']) {
    const refused = await pay(link.productId, method);
    check(`order by ${method} refused`, refused.status === 403 && !refused.body.url, refused);
  }
  const plain = await prisma.product.create({ data: { accountId: shop.accountId, name: 'Plain', slug: `plain-${run}`, priceCents: 1000, currency: 'USD' } });
  check('a normal product is refused too', (await pay(plain.id)).status === 403);
  check('no order was created', (await orders()) === had);
  const shown = previewMethods();
  check('preview has all 33 methods', shown.length === 33);
  check('preview carries no number or address', shown.every((m) => !m.chat && !m.iconUrl) && !JSON.stringify(shown).includes('212600000000'));

  // The dated allowance for stores from before the change.
  await prisma.account.update({ where: { id: shop.accountId }, data: { trialEndsAt: new Date(Date.now() + DAY) } });
  check('allowed until the date', (await pay(link.productId)).status === 200);
  await prisma.account.update({ where: { id: shop.accountId }, data: { trialEndsAt: new Date(Date.now() - 1000) } });
  check('refused after it', (await pay(link.productId)).status === 403);

  // A buyer is not sent back to a checkout that takes nothing.
  await prisma.order.updateMany({ where: { accountId: shop.accountId }, data: { status: 'PENDING', createdAt: new Date(Date.now() - 30 * 3600_000) } });
  check('no reminder emails while in preview', (await runRecovery(shop.accountId)).due === 0);
  await prisma.account.update({ where: { id: shop.accountId }, data: { trialEndsAt: new Date(Date.now() + DAY) } });
  check('reminders are due again once it takes payments', (await runRecovery(shop.accountId)).due > 0);
  await prisma.account.update({ where: { id: shop.accountId }, data: { trialEndsAt: null } });

  // Buying.
  check('plans are on sale', await plansOnSale());
  const first = await createPlanCheckout(shop.accountId, 'STARTER', 'month');
  const again = await createPlanCheckout(shop.accountId, 'STARTER', 'month');
  const planLink = async (url?: string) => prisma.paymentLink.findUniqueOrThrow({ where: { token: url!.split('/l/')[1] } });
  const starter = await planLink(first.url);
  check('plan link is in the selling store at the list price', starter.accountId === seller.accountId && starter.amountCents === 490 && starter.singleUse);
  check('asking twice reuses the link', first.url === again.url);
  check('opening the link starts nothing', (await account(shop.accountId)).planTier === 'FREE');
  const buy = async (l: { productId: string }) => {
    const res = await pay(l.productId);
    check('plan order placed', res.status === 200, res);
    return prisma.order.findFirstOrThrow({ where: { productId: l.productId }, orderBy: { createdAt: 'desc' } });
  };
  await prisma.checkoutProfile.update({ where: { accountId: shop.accountId }, data: { design: 'HERO' } });
  const designNow = async () => (await prisma.checkoutProfile.findUniqueOrThrow({ where: { accountId: shop.accountId } })).design;
  const shift = (d: string, interval: 'month' | 'year', times: number) => addPeriod(new Date(`${d}T10:00:00Z`), interval, times).toISOString().slice(0, 10);
  check('a month from the 29th to 31st ends inside the next month', shift('2027-01-29', 'month', 1) === '2027-02-28' && shift('2027-01-31', 'month', 1) === '2027-02-28' && shift('2027-03-31', 'month', 1) === '2027-04-30' && shift('2026-12-31', 'month', 1) === '2027-01-31');
  check('taking a period back at a month end too', shift('2027-03-31', 'month', -1) === '2027-02-28' && shift('2028-02-29', 'year', 1) === '2029-02-28' && shift('2027-01-15', 'month', -1) === '2026-12-15');
  const order1 = await buy(starter);
  check('an unpaid order starts nothing', !(await startPaidPlan(order1.id)) && (await account(shop.accountId)).planTier === 'FREE');
  await Promise.all([markPaid(order1.id), markPaid(order1.id)]);
  check('paid: plan on', (await account(shop.accountId)).planTier === 'STARTER' && takesPayments(await account(shop.accountId)));
  check('a design outside the plan goes back to Classic', (await designNow()) === 'CLASSIC');
  check('for one month', Math.abs(days((await sub(shop.accountId))?.currentPeriodEnd) - 30) < 3, await sub(shop.accountId));
  check('buyers can pay now', (await pay(link.productId)).status === 200);
  check('the same order never counts twice', !(await startPaidPlan(order1.id)));

  const order2 = await buy(await planLink((await createPlanCheckout(shop.accountId, 'STARTER', 'month')).url));
  await markPaid(order2.id);
  check('renewing early adds to the days left', Math.abs(days((await sub(shop.accountId))?.currentPeriodEnd) - 61) < 4, days((await sub(shop.accountId))?.currentPeriodEnd));
  await markRefunded(order2.id, { notify: false });
  check('refund takes that month back', Math.abs(days((await sub(shop.accountId))?.currentPeriodEnd) - 30) < 3 && (await account(shop.accountId)).planTier === 'STARTER');
  await markRefunded(order1.id, { notify: false });
  check('refunding the rest ends the plan', (await account(shop.accountId)).planTier === 'FREE' && !takesPayments(await account(shop.accountId)));

  // A crash between payment and plan is picked up by housekeeping.
  await prisma.checkoutProfile.update({ where: { accountId: shop.accountId }, data: { design: 'HERO' } });
  const order3 = await buy(await planLink((await createPlanCheckout(shop.accountId, 'PROFESSIONAL', 'year')).url));
  await prisma.order.update({ where: { id: order3.id }, data: { status: 'PAID' } });
  const swept = await sweepStorePlans();
  check('housekeeping starts a missed plan', swept.started === 1 && (await account(shop.accountId)).planTier === 'PROFESSIONAL', swept);
  check('Professional keeps the design', (await designNow()) === 'HERO');
  check('once', (await sweepStorePlans()).started === 0);
  check('for a year', Math.abs(days((await sub(shop.accountId))?.currentPeriodEnd) - 365) < 2);

  // Someone else's store cannot hand out plans.
  const rogue = await store('rogue', { planTier: 'AGENCY' });
  const fake = await prisma.paymentLink.findUniqueOrThrow({ where: { id: await openFirstLink(rogue, draft) } });
  await prisma.paymentLink.update({ where: { id: fake.id }, data: { externalId: 'plan:x', metadata: { plan: { accountId: rogue.accountId, tier: 'AGENCY', interval: 'year' } } } });
  const fakeOrder = await prisma.order.create({ data: { accountId: rogue.accountId, productId: fake.productId, ref: `R${run}`.toUpperCase(), nonce: randomUUID(), buyerName: 'x', buyerEmail: 'x@example.com', amountCents: 1, currency: 'USD', status: 'PAID' } as never });
  check('metadata in another store does nothing', !(await startPaidPlan(fakeOrder.id)) && !(await sub(rogue.accountId)));

  // Ending.
  const end = async (ms: number) => prisma.billingSubscription.update({ where: { accountId: shop.accountId }, data: { currentPeriodEnd: new Date(Date.now() + ms) } });
  await end(-DAY);
  await sweepStorePlans();
  check('still open in the 3 days after', takesPayments(await account(shop.accountId)));
  await end(-4 * DAY);
  await prisma.billingSubscription.create({ data: { accountId: rogue.accountId, provider: 'stripe', tier: 'AGENCY', status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() - 9 * DAY) } });
  check('then the plan ends', (await sweepStorePlans()).ended === 1 && (await account(shop.accountId)).planTier === 'FREE');
  check('the selling store and other plans are untouched', (await account(seller.accountId)).planTier === 'AGENCY' && (await account(rogue.accountId)).planTier === 'AGENCY');
  check('the store keeps its link and orders', (await prisma.paymentLink.count({ where: { accountId: shop.accountId } })) === 1 && (await orders()) > 0);
  check('the selling store cannot buy from itself', Boolean((await createPlanCheckout(seller.accountId, 'STARTER', 'month')).error));
  check('preview context still loads', Boolean(await loadMerchantContext(shop.accountId)));

  await prisma.account.deleteMany({ where: { id: { in: accounts } } });
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
