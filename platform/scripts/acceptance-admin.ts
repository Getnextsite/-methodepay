/**
 * The owner's admin area and paying for a plan over WhatsApp.
 * Run against a throwaway local database: npm run acceptance:admin
 */
import './acceptance/server-only.cjs';
import './acceptance/dead-mail.cjs';
// @ts-expect-error -- plain JS stand-in
import { visitor } from './acceptance/next-headers.cjs';
import { decidePlanOrderAction, setMerchantPlanAction, setMerchantSuspendedAction } from '../src/app/platform/actions';
import { createSession } from '../src/lib/auth';
import { createPlanCheckout, orderPlanOnWhatsapp, planCheckoutUrl } from '../src/lib/billing';
import { prisma } from '../src/lib/db';
import { openFirstLink } from '../src/lib/first-link';
import { provisionAccountDefaults } from '../src/lib/gateway/context';
import { readLinkDraft } from '../src/lib/link-draft';
import { decidePlanOrder, listMerchants, listPlanOrders, merchantDetail, merchantOverview, setMerchantPlan, setMerchantSuspended } from '../src/lib/merchants';
import { requirePlatformAdmin } from '../src/lib/platform';
import { planMessage, planPaymentWays, sweepStorePlans } from '../src/lib/plan-store';
import { takesPayments } from '../src/lib/receiving';

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing: DATABASE_URL is not a local database.');
for (const key of ['FREEMIUS_PRODUCT_ID', 'FREEMIUS_SECRET_KEY', 'PLATFORM_STRIPE_SECRET_KEY', 'PLAN_STORE_SLUG', 'PLATFORM_ADMIN_USER_IDS']) delete process.env[key];

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, seen?: unknown) {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(seen)}`}`);
}

const DAY = 86_400_000;
const ME = 'admin@example.com';
const run = Date.now().toString(36);
const accounts: string[] = [];
async function store(name: string, data: object = {}) {
  const user = await prisma.user.create({ data: { email: `${name}-${run}@example.com`, name, passwordHash: 'x' } });
  const account = await prisma.account.create({ data: { name: `${name} ${run}`, slug: `${name}-${run}`, planTier: 'FREE', memberships: { create: { userId: user.id, role: 'OWNER' } }, ...data } });
  await provisionAccountDefaults(account.id, name);
  accounts.push(account.id);
  return { ...account, accountId: account.id, userId: user.id, email: user.email };
}
const draft = readLinkDraft(JSON.stringify({ title: 'Logo', amount: '49.00', currency: 'USD', method: 'whatsapp', to: '+212600000000' })).draft!;
const account = (id: string) => prisma.account.findUniqueOrThrow({ where: { id } });
const sub = (id: string) => prisma.billingSubscription.findUnique({ where: { accountId: id } });
const order = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
const daysLeft = async (id: string) => (((await sub(id))?.currentPeriodEnd?.getTime() ?? 0) - Date.now()) / DAY;
const outcome = async (work: Promise<unknown>) => work.then(() => 'done', (e: { digest?: string; message?: string }) => e.digest ?? e.message ?? 'error');

async function main() {
  const seller = await store('seller', { planTier: 'AGENCY' });
  await openFirstLink(seller, draft);
  const shop = await store('shop');
  const other = await store('other');

  // Who gets in.
  const form = (values: Record<string, string>) => Object.entries(values).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
  const everyAction = () => Promise.all([
    outcome(decidePlanOrderAction(undefined, form({ id: 'x', decision: 'approve', note: 'x' }))),
    outcome(setMerchantPlanAction(undefined, form({ id: shop.id, tier: 'AGENCY', until: '2027-06-01', reason: 'x' }))),
    outcome(setMerchantSuspendedAction(undefined, form({ id: shop.id, suspend: '1', reason: 'x' }))),
  ]);
  visitor.jar.clear();
  check('signed out: every action refused', (await everyAction()).every((r) => r.startsWith('NEXT_REDIRECT')), await everyAction());
  await createSession(shop.userId);
  const refused = await everyAction();
  check('a merchant: every action refused as not found', refused.every((r) => /NOT_FOUND|;404/.test(r)), refused);
  process.env.PLATFORM_ADMIN_USER_IDS = shop.userId;
  const no2fa = await everyAction();
  check('on the list without two-factor: still refused', no2fa.every((r) => r.includes('/dashboard/security')), no2fa);
  await prisma.user.update({ where: { id: shop.userId }, data: { totpEnabledAt: new Date() } });
  check('on the list with two-factor: let in', (await requirePlatformAdmin()).id === shop.userId);
  delete process.env.PLATFORM_ADMIN_USER_IDS;
  check('nothing was changed by the refused ones', (await account(shop.id)).planTier === 'FREE' && !(await account(shop.id)).suspendedAt);

  // Ordering on WhatsApp.
  check('no WhatsApp order while plans are not sold', Boolean((await orderPlanOnWhatsapp(shop, 'PROFESSIONAL', 'month', '')).error));
  process.env.PLAN_STORE_SLUG = seller.slug;
  check('choosing a plan leads to our plan checkout', (await planCheckoutUrl(shop.id, 'PROFESSIONAL', 'year')).url === '/dashboard/billing/checkout?plan=professional&interval=year');
  check('the number is the selling store’s', (await planPaymentWays(1100)).whatsapp === '212600000000', await planPaymentWays(1100));
  const placed = await orderPlanOnWhatsapp(shop, 'PROFESSIONAL', 'month', '+212611111111');
  const first = await order(placed.orderId!);
  check('the order is in the selling store, at the list price, waiting', first.accountId === seller.id && first.amountCents === 1100 && first.currency === 'USD' && first.status === 'AWAITING_VERIFICATION' && first.paymentMethod === 'whatsapp', first);
  check('no plan before it is approved', (await account(shop.id)).planTier === 'FREE' && !takesPayments(await account(shop.id)));
  check('ordering again uses the same order', (await orderPlanOnWhatsapp(shop, 'PROFESSIONAL', 'month', '')).orderId === first.id);
  const yearly = await orderPlanOnWhatsapp(shop, 'PROFESSIONAL', 'year', '');
  check('another period is another order', Boolean(yearly.orderId) && yearly.orderId !== first.id);
  const message = planMessage(first, { tier: 'PROFESSIONAL', interval: 'month' }, shop);
  check('the message names the order, plan, amount, store and email', [first.ref, 'Professional, 1 month', '$11.00', shop.name, shop.slug, shop.email].every((x) => message.includes(x)), message);
  check('the other way to pay still works', Boolean((await createPlanCheckout(shop.id, 'PROFESSIONAL', 'month')).url));
  check('the selling store cannot order from itself', Boolean((await orderPlanOnWhatsapp(seller, 'STARTER', 'month', '')).error));

  // What the owner sees.
  const waiting = await listPlanOrders({ open: true });
  const row = waiting.find((o) => o.id === first.id);
  check('the order shows with its store and number', row?.store?.id === shop.id && row.buyerPhone === '+212611111111' && row.plan === 'Professional, 1 month', row);
  check('orders for products are not listed', waiting.every((o) => o.product.paymentLink?.externalId?.startsWith('plan:')));
  check('counted as waiting', (await merchantOverview()).waiting === 2);
  const find = async (query: string, filter: 'all' | 'plan' | 'none' | 'suspended' = 'all') => (await listMerchants({ query, filter, page: 1, perPage: 50 })).rows;
  check('found by store name and by the owner’s email', (await find(shop.name))[0]?.id === shop.id && (await find(shop.email))[0]?.id === shop.id);
  check('shown as preview only', (await find(shop.name))[0]?.state === 'preview' && (await find(shop.name, 'none')).length === 1 && (await find(shop.name, 'plan')).length === 0);

  // Deciding.
  const buyerOrder = await prisma.order.create({ data: { accountId: seller.id, productId: (await prisma.product.findFirstOrThrow({ where: { accountId: seller.id, name: 'Logo' } })).id, ref: `L${run}`.toUpperCase(), nonce: `n${run}`, buyerName: 'x', buyerEmail: 'secret-buyer@example.com', amountCents: 4900, currency: 'USD' } });
  check('a buyer’s order cannot be approved here', !(await decidePlanOrder(buyerOrder.id, 'approve', ME, 'x')).ok && (await order(buyerOrder.id)).status === 'PENDING');
  check('approving needs what was checked', !(await decidePlanOrder(first.id, 'approve', ME, '')).ok && (await order(first.id)).status === 'AWAITING_VERIFICATION');
  const both = await Promise.all([decidePlanOrder(first.id, 'approve', ME, '$11 arrived'), decidePlanOrder(first.id, 'approve', ME, '$11 arrived')]);
  check('approved twice at once counts once', both.filter((r) => r.ok).length === 1, both);
  check('plan on for a month', (await account(shop.id)).planTier === 'PROFESSIONAL' && takesPayments(await account(shop.id)) && Math.abs((await daysLeft(shop.id)) - 30) < 3);
  const paid = await merchantOverview();
  check('counted as paid', paid.paid.length === 1 && paid.paid[0].cents === 1100 && paid.waiting === 1, paid);
  check('a paid order cannot be cancelled', !(await decidePlanOrder(first.id, 'cancel', ME, 'x')).ok && (await order(first.id)).status === 'PAID');
  check('a waiting order can', (await decidePlanOrder(yearly.orderId!, 'cancel', ME, 'changed mind')).ok && (await order(yearly.orderId!)).status === 'CANCELLED');
  check('a cancelled order cannot be approved', !(await decidePlanOrder(yearly.orderId!, 'approve', ME, 'x')).ok && (await order(yearly.orderId!)).status === 'CANCELLED');
  check('refund takes the plan back', (await decidePlanOrder(first.id, 'refund', ME, 'sent back')).ok && (await account(shop.id)).planTier === 'FREE');
  check('a refund counts once', !(await decidePlanOrder(first.id, 'refund', ME, 'again')).ok);

  // Plans by hand.
  const until = new Date(Date.now() + 60 * DAY);
  check('needs a reason', !(await setMerchantPlan(shop.id, 'STARTER', until, ME, '')).ok);
  check('needs a sensible end date', !(await setMerchantPlan(shop.id, 'STARTER', null, ME, 'x')).ok && !(await setMerchantPlan(shop.id, 'STARTER', new Date(NaN), ME, 'x')).ok && !(await setMerchantPlan(shop.id, 'STARTER', new Date(Date.now() - DAY), ME, 'x')).ok && !(await setMerchantPlan(shop.id, 'STARTER', new Date(Date.now() + 2000 * DAY), ME, 'x')).ok);
  await prisma.checkoutProfile.update({ where: { accountId: shop.id }, data: { design: 'HERO' } });
  check('a plan by hand', (await setMerchantPlan(shop.id, 'STARTER', until, ME, 'paid in cash')).ok && (await account(shop.id)).planTier === 'STARTER' && takesPayments(await account(shop.id)) && Math.abs((await daysLeft(shop.id)) - 60) < 1);
  check('its design fits the plan', (await prisma.checkoutProfile.findUniqueOrThrow({ where: { accountId: shop.id } })).design === 'CLASSIC');
  check('paying later adds to it', (await decidePlanOrder((await orderPlanOnWhatsapp(shop, 'STARTER', 'month', '')).orderId!, 'approve', ME, 'arrived')).ok && Math.abs((await daysLeft(shop.id)) - 90) < 3, await daysLeft(shop.id));
  check('ended by hand', (await setMerchantPlan(shop.id, 'FREE', null, ME, 'asked to stop')).ok && !takesPayments(await account(shop.id)));
  await setMerchantPlan(other.id, 'AGENCY', until, ME, 'gift');
  await prisma.billingSubscription.update({ where: { accountId: other.id }, data: { currentPeriodEnd: new Date(Date.now() - 4 * DAY) } });
  await sweepStorePlans();
  check('a plan by hand ends by itself', (await account(other.id)).planTier === 'FREE');
  await prisma.billingSubscription.update({ where: { accountId: other.id }, data: { provider: 'stripe', tier: 'AGENCY', status: 'ACTIVE' } });
  check('a plan billed elsewhere is left alone', !(await setMerchantPlan(other.id, 'FREE', null, ME, 'x')).ok && (await sub(other.id))?.tier === 'AGENCY');

  // Suspending.
  check('needs a reason', !(await setMerchantSuspended(shop.id, true, ME, '')).ok);
  check('suspended', (await setMerchantSuspended(shop.id, true, ME, 'complaints')).ok && Boolean((await account(shop.id)).suspendedAt) && (await find(shop.name, 'suspended'))[0]?.state === 'suspended');
  check('suspending twice changes nothing', !(await setMerchantSuspended(shop.id, true, ME, 'x')).ok);
  check('restored', (await setMerchantSuspended(shop.id, false, ME, '')).ok && !(await account(shop.id)).suspendedAt);
  check('the selling store cannot be suspended or lose its plan', !(await setMerchantSuspended(seller.id, true, ME, 'x')).ok && !(await setMerchantPlan(seller.id, 'FREE', null, ME, 'x')).ok && (await account(seller.id)).planTier === 'AGENCY');

  // The record.
  const detail = await merchantDetail(shop.id);
  const notes = detail!.history.map((h) => h.note).join('\n');
  check('every change is on record with who and why', detail!.history.every((h) => h.actor === ME) && ['$11 arrived', 'changed mind', 'sent back', 'paid in cash', 'asked to stop', 'complaints', 'Store restored'].every((x) => notes.includes(x)), notes);
  check('one approval on record for the order approved twice', detail!.history.filter((h) => h.note.includes(`${first.ref} approved`)).length === 1);
  check('no buyer is shown', !JSON.stringify([await merchantDetail(seller.id), await find('')]).includes('secret-buyer'));
  check('an unknown store', (await merchantDetail('nope')) === null && !(await setMerchantPlan('nope', 'FREE', null, ME, 'x')).ok);

  await prisma.account.deleteMany({ where: { id: { in: accounts } } });
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
