/**
 * Acceptance suite for product options and quantity.
 *
 *   npm run acceptance:variants
 *
 * Uses the real checkout route, coupon route and order lifecycle on a local database.
 */
import './acceptance/server-only.cjs';
import './acceptance/next-headers.cjs';
import { randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/db';
import { provisionAccountDefaults } from '../src/lib/gateway/context';
import { fillPlaceholders } from '../src/lib/gateway/initiate';
import { chooseItem, discountOn, itemName, orderedName, parseVariants, priceRange } from '../src/lib/items';
import { markPaid, markRefunded, serializeOrder } from '../src/lib/orders';
import { saveVariants } from '../src/lib/variants';

// No mail leaves this suite.
process.env.SMTP_HOST = '';

let passed = 0;
let failed = 0;
function check(id: string, name: string, ok: boolean, detail: unknown = '') {
  if (ok) passed++;
  else failed++;
  console.log(ok ? `  ok    ${id}  ${name}` : `  FAIL  ${id}  ${name}  ${JSON.stringify(detail)}`);
}

async function main() {
  if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) throw new Error('This suite only runs on a local database.');
  const { POST } = await import('../src/app/api/checkout/route');
  const coupon = await import('../src/app/api/checkout/coupon/route');

  console.log('\nThe rules');
  const base = { priceCents: 1_000, manageStock: false, stock: 0, maxQuantity: 5, durationDays: 0, linkOnly: false, variantLabel: null };
  const plain = chooseItem(base, [], {});
  check('R1', 'a product without options sells one at its own price', plain.ok && plain.quantity === 1 && plain.subtotalCents === 1_000);
  const refused = (q: unknown) => !chooseItem(base, [], { quantity: q as number }).ok;
  check('R2', 'zero, negative, broken and too large quantities are refused', [0, -1, 1.5, NaN, 6, Infinity, 1e12].every(refused));
  check('R3', 'a subscription and a payment link are sold one at a time', !chooseItem({ ...base, durationDays: 30 }, [], { quantity: 2 }).ok && !chooseItem({ ...base, linkOnly: true }, [], { quantity: 2 }).ok);
  check('R4', 'an amount the database cannot hold is refused', !chooseItem({ ...base, priceCents: 900_000_000 }, [], { quantity: 5 }).ok);
  const err = (rows: unknown) => parseVariants(rows, 'USD').error ?? '';
  check('R5', 'the editor refuses no name, a repeated name, a bad price, too many, and none on sale', /needs a name/.test(err([{ name: ' ' }])) && /two options/.test(err([{ name: 'S' }, { name: 's' }])) && /number/.test(err([{ name: 'S', price: '-4' }])) && /up to 50/.test(err(Array.from({ length: 51 }, (_, i) => ({ name: `${i}` })))) && /at least one/.test(err([{ name: 'S', active: false }])) && Boolean(err('{')));
  const range = priceRange(base, [{ priceCents: null, active: true }, { priceCents: 700, active: true }, { priceCents: 1, active: false }]);
  check('R6', 'the "From" price ignores options that are off', range.from === 700 && range.varies && range.highest === 5_000, range);
  check('R7', 'names read well', itemName('Shirt', 'Large', 2) === 'Shirt (Large) × 2' && orderedName({ meta: {} }, 'Shirt') === 'Shirt' && orderedName({ meta: null }, 'Shirt') === 'Shirt');

  const RUN = randomBytes(4).toString('hex');
  const account = await prisma.account.create({ data: { name: `Options ${RUN}`, slug: `options-${RUN}`, planTier: 'PROFESSIONAL' } });
  await provisionAccountDefaults(account.id, 'Options');
  await prisma.checkoutProfile.update({ where: { accountId: account.id }, data: { fieldVisibility: {} } });
  await prisma.paymentMethodConfig.upsert({
    where: { accountId_key: { accountId: account.id, key: 'whatsapp' } },
    create: { accountId: account.id, key: 'whatsapp', enabled: true, config: { number: '15550001111' } },
    update: { enabled: true, config: { number: '15550001111' } },
  });
  await prisma.coupon.createMany({ data: [{ accountId: account.id, code: 'TEN', type: 'PERCENT', value: 10 }, { accountId: account.id, code: 'OFF5', type: 'FIXED', value: 500 }] });
  const shirt = await prisma.product.create({ data: { accountId: account.id, name: 'Shirt', slug: 'shirt', priceCents: 2_000, currency: 'USD', maxQuantity: 5, manageStock: true, variantLabel: 'Size' } });
  const other = await prisma.product.create({ data: { accountId: account.id, name: 'Mug', slug: 'mug', priceCents: 900, currency: 'USD' } });
  const rows = parseVariants(JSON.stringify([{ name: 'Small', price: '', stock: 4 }, { name: 'Large', price: '25.00', stock: 3 }, { name: 'Old', stock: 9, active: false }]), 'USD').rows ?? [];
  const save = (r: typeof rows) => prisma.$transaction((tx) => saveVariants(tx, shirt.id, r, true));
  const all = () => prisma.productVariant.findMany({ where: { productId: shirt.id }, orderBy: { position: 'asc' } });
  const stockOf = async (name: string) => (await all()).find((v) => v.name === name)?.stock;
  const total = async () => (await prisma.product.findUniqueOrThrow({ where: { id: shirt.id } })).stock;
  let n = 0;
  const buy = async (patch: object) => {
    const res = await POST(new NextRequest('https://pay.test/api/checkout', { method: 'POST', body: JSON.stringify({ productId: shirt.id, paymentMethod: 'whatsapp', buyerName: 'Amina', buyerEmail: `b${n++}-${RUN}@example.com`, ...patch }) }));
    const json = (await res.json()) as { error?: string; ref?: string };
    return { status: res.status, error: json.error ?? '', order: res.ok ? await prisma.order.findFirstOrThrow({ where: { accountId: account.id }, orderBy: { createdAt: 'desc' }, include: { product: true } }) : null };
  };
  try {
    console.log('\nSaving options');
    await save(rows);
    const first = await all();
    check('S1', 'options are stored in order and the product count is what can be sold', first.map((v) => v.name).join() === 'Small,Large,Old' && (await total()) === 7);
    await save(rows);
    const again = await all();
    check('S2', 'saving twice changes nothing and keeps the ids', again.map((v) => v.id).join() === first.map((v) => v.id).join());
    const [small, large, old] = first;
    await save([{ ...rows[1], id: large.id, name: 'Large' }, { ...rows[0], id: small.id, name: 'S' }, { ...rows[2], id: old.id }]);
    const renamed = await all();
    check('S3', 'a rename and a new order keep the ids', renamed.map((v) => v.id).join() === [large.id, small.id, old.id].join() && renamed[1].name === 'S');
    await save([{ ...rows[0], id: small.id }, { ...rows[1], id: large.id }, { ...rows[2], id: old.id }]);

    console.log('\nTaking the order');
    const none = await buy({});
    check('O1', 'no option chosen stops the order', none.status === 400 && /Choose a size/.test(none.error), none);
    const mug = await prisma.productVariant.create({ data: { productId: other.id, name: 'Blue', priceCents: 1 } });
    check('O2', 'an option of another product, or one that is off, is refused', (await buy({ variantId: mug.id })).status === 409 && (await buy({ variantId: old.id })).status === 409);
    await prisma.productVariant.delete({ where: { id: mug.id } });
    check('O3', 'more than the limit, or than is left, is refused', (await buy({ variantId: small.id, quantity: 6 })).status === 400 && /Only 3 left/.test((await buy({ variantId: large.id, quantity: 4 })).error));
    check('O4', 'nothing was ordered so far', (await prisma.order.count({ where: { accountId: account.id } })) === 0);
    const { order, error } = await buy({ variantId: large.id, quantity: '2', priceCents: 1, amountCents: 1 });
    check('O5', 'two at the option’s price, whatever amount is posted', order?.amountCents === 5_000, { error, amount: order?.amountCents });
    if (!order) throw new Error('No order to go on with.');
    const api = serializeOrder(order, order.product);
    check('O6', 'the API and webhooks say what was bought', api.quantity === 2 && api.variant?.name === 'Large' && api.variant.id === large.id);
    check('O7', 'so does the WhatsApp message', fillPlaceholders('{product_name}', order, order.product) === 'Shirt (Large) × 2');
    const single = await buy({ productId: other.id });
    check('O8', 'a product without options is unchanged', single.order?.amountCents === 900 && !('item' in (single.order.meta as object)) && serializeOrder(single.order).quantity === 1 && serializeOrder(single.order).variant === null, single);
    check('O9', 'and still sells one at a time', (await buy({ productId: other.id, quantity: 2 })).status === 400);

    console.log('\nDiscounts');
    const ten = await buy({ variantId: large.id, quantity: 2, couponCode: 'TEN' });
    const five = await buy({ variantId: large.id, quantity: 2, couponCode: 'OFF5' });
    check('D1', 'a percentage counts for every unit, a fixed amount once', ten.order?.amountCents === 4_500 && five.order?.amountCents === 4_500, [ten.order?.amountCents, five.order?.amountCents]);
    const seen = await Promise.all(['TEN', 'OFF5'].map(async (code) => (await (await coupon.POST(new NextRequest('https://pay.test/api/checkout/coupon', { method: 'POST', body: JSON.stringify({ productId: shirt.id, code }) }))).json()) as { rule: Parameters<typeof discountOn>[1] }));
    check('D2', 'the checkout shows the same discount the order gets', seen.every((s) => discountOn(5_000, s.rule) === 500), seen);

    console.log('\nStock');
    await Promise.all([markPaid(order.id), markPaid(order.id)]);
    check('T1', 'payment takes both units, once', (await stockOf('Large')) === 1 && (await stockOf('Small')) === 4 && (await total()) === 5, [await all(), await total()]);
    await save([{ ...rows[0], id: small.id, stock: 4 }, { ...rows[1], id: large.id, name: 'Extra large', priceCents: 9_900, stock: 1 }, { ...rows[2], id: old.id }]);
    const kept = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    check('T2', 'editing the product later does not change the order', orderedName(kept, 'Shirt') === 'Shirt (Large) × 2' && kept.amountCents === 5_000);
    await markRefunded(order.id, { notify: false });
    check('T3', 'a refund puts both back', (await stockOf('Extra large')) === 3 && (await total()) === 7);
    if (ten.order) await markRefunded(ten.order.id, { notify: false });
    check('T4', 'refunding an order that was never paid adds nothing', (await total()) === 7);
    if (five.order) await markPaid(five.order.id);
    await save([{ ...rows[0], id: small.id, stock: 4 }]);
    if (five.order) await markRefunded(five.order.id, { notify: false });
    check('T5', 'a refund still works after the option was removed', (await prisma.order.findUniqueOrThrow({ where: { id: five.order!.id } })).status === 'REFUNDED' && (await all()).length === 1);
  } finally {
    await prisma.order.deleteMany({ where: { accountId: account.id } });
    await prisma.account.delete({ where: { id: account.id } }).catch(() => {});
  }

  console.log(`\n${passed} passed, ${failed} failed`);
}

main()
  .catch((error) => {
    console.error(error);
    failed++;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(failed ? 1 : 0);
  });
