/**
 * Acceptance suite for a store's own checkout fields and the website codes.
 *
 *   npm run acceptance:embed
 *
 * Uses the real checkout route and a local database.
 */
import './acceptance/server-only.cjs';
import './acceptance/next-headers.cjs';
import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/db';
import { answersFrom, missingBuyerField, parseFieldEditor, readCustomFields } from '../src/lib/checkout/custom-fields';
import { embedHtml, embedShortcode, inkOn } from '../src/lib/embed-code';
import { provisionAccountDefaults } from '../src/lib/gateway/context';
import { serializeOrder } from '../src/lib/orders';

// No mail leaves this suite.
process.env.SMTP_HOST = '';

let passed = 0;
let failed = 0;
function check(id: string, name: string, ok: boolean, detail: unknown = '') {
  if (ok) passed++;
  else failed++;
  console.log(ok ? `  ok    ${id}  ${name}` : `  FAIL  ${id}  ${name}  ${JSON.stringify(detail)}`);
}

const EDITOR = [
  { id: 'size', label: 'Size', type: 'select', required: true, options: ['Small', 'Medium, slim', '', 'Medium, slim'], help: 'Ask us', link: '' },
  { id: 'terms', label: 'I accept the terms', type: 'checkbox', required: true, options: [], help: '', link: 'https://shop.test/terms' },
  { id: 'extras', label: 'Extras', type: 'checkboxes', required: false, options: ['Gift wrap', 'Card'], help: '', link: '' },
  { id: 'nick', label: 'Nickname', type: 'text', required: false, options: [], help: '', link: '' },
];

async function main() {
  if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) throw new Error('This suite only runs on a local database.');
  const { POST } = await import('../src/app/api/checkout/route');

  console.log('\nThe editor');
  const saved = parseFieldEditor(JSON.stringify(EDITOR));
  check('E1', 'fields are stored tidy: empty and repeated choices are dropped', !saved.error && saved.fields.length === 4 && saved.fields[0].options.join('|') === 'Small|Medium, slim', saved);
  const err = (patch: object) => parseFieldEditor(JSON.stringify([{ ...EDITOR[0], ...patch }])).error ?? '';
  check('E2', 'a field with no label, or no choices, is refused', /no label/.test(err({ label: ' ' })) && /no choices/.test(err({ options: [' '] })));
  check('E3', 'two fields with one label are refused', /Two of your own/.test(parseFieldEditor(JSON.stringify([EDITOR[0], { ...EDITOR[3], label: 'size' }])).error ?? ''));
  check('E4', 'a script link is refused', /https/.test(parseFieldEditor(JSON.stringify([{ ...EDITOR[1], link: 'javascript:alert(1)' }])).error ?? ''));
  check('E5', 'broken input is refused, not stored', Boolean(parseFieldEditor('{').error) && Boolean(parseFieldEditor('{}').error) && Boolean(parseFieldEditor(JSON.stringify(Array.from({ length: 16 }, () => EDITOR[3]))).error));
  check('E6', 'fields saved before this version still work', readCustomFields([{ label: 'Old', type: 'select', options: 'a, b' }, { label: 'Plain' }]).map((f) => f.id + f.type + f.options.length).join() === '0select2,1text0');

  console.log('\nTaking the order');
  const RUN = randomBytes(4).toString('hex');
  const account = await prisma.account.create({ data: { name: `Embed ${RUN}`, slug: `embed-${RUN}`, planTier: 'PROFESSIONAL' } });
  await provisionAccountDefaults(account.id, 'Embed');
  await prisma.checkoutProfile.update({ where: { accountId: account.id }, data: { customFields: saved.fields as object[], fieldVisibility: { phone: 'required', city: 'optional' } } });
  await prisma.paymentMethodConfig.upsert({
    where: { accountId_key: { accountId: account.id, key: 'whatsapp' } },
    create: { accountId: account.id, key: 'whatsapp', enabled: true, config: { number: '15550001111' } },
    update: { enabled: true, config: { number: '15550001111' } },
  });
  const product = await prisma.product.create({ data: { accountId: account.id, name: 'Shirt', slug: 'shirt', priceCents: 2_000, currency: 'USD' } });
  const good = { productId: product.id, paymentMethod: 'whatsapp', buyerName: 'Amina', buyerEmail: `a-${RUN}@example.com`, buyerPhone: '+15550002222', custom_size: 'Medium, slim', custom_terms: 'Yes', custom_extras: ['Gift wrap', 'Card'] };
  const send = async (patch: object) => {
    const res = await POST(new NextRequest('https://pay.test/api/checkout', { method: 'POST', body: JSON.stringify({ ...good, ...patch }) }));
    return { status: res.status, json: (await res.json()) as { error?: string; ref?: string } };
  };
  try {
    const none = await send({ custom_size: '' });
    check('O1', 'a required dropdown left empty stops the order', none.status === 400 && /"Size"/.test(none.json.error ?? ''), none);
    const terms = await send({ custom_terms: undefined });
    check('O2', 'so does a required checkbox', terms.status === 400 && /tick "I accept the terms"/.test(terms.json.error ?? ''), terms);
    const phone = await send({ buyerPhone: ' ' });
    check('O3', 'and a standard field the store requires', phone.status === 400 && /"Phone"/.test(phone.json.error ?? ''), phone);
    check('O4', 'an answer that is not on the list is refused', (await send({ custom_size: 'Huge' })).status === 400);
    check('O5', 'nothing was ordered so far', (await prisma.order.count({ where: { accountId: account.id } })) === 0);
    const ok = await send({ custom_evil: 'x', custom_nick: '<b>Mimi</b>' });
    const order = await prisma.order.findFirst({ where: { accountId: account.id } });
    const fields = order ? serializeOrder(order).custom_fields : {};
    check('O6', 'a complete order goes through, answers under their questions, unknown ones dropped', ok.status === 200 && isDeepStrictEqual({ ...fields }, { Size: 'Medium, slim', 'I accept the terms': 'Yes', Extras: 'Gift wrap, Card', Nickname: '<b>Mimi</b>' }), { ok, fields });
    check('O7', 'a renewal is not asked again', !answersFrom(saved.fields, {}, false).error);
    check('O8', 'a shipped product needs an address whatever the settings', missingBuyerField({}, {}, true) === 'Country' && missingBuyerField({}, {}, false) === null);
  } finally {
    await prisma.order.deleteMany({ where: { accountId: account.id } });
    await prisma.account.delete({ where: { id: account.id } }).catch(() => {});
  }

  console.log('\nThe codes');
  const url = 'https://app.methodepay.com/c/atlas/pro';
  const nasty = embedHtml({ url, kind: 'popup', text: 'Buy "now" <script>', color: 'red;x' });
  check('C1', 'the HTML code is a working link even without its script', nasty.startsWith(`<a href="${url}" data-methodepay="popup"`) && nasty.includes('src="https://app.methodepay.com/embed.js"'));
  check('C2', 'text and colour cannot break out of it', nasty.includes('Buy &quot;now&quot; &lt;script&gt;') && nasty.includes('background:#0f3b33'));
  check('C3', 'the simple button has no script', !embedHtml({ url, kind: 'link', text: 'Buy', color: '#ffffff' }).includes('<script'));
  check('C4', 'nor can they end the shortcode', embedShortcode({ url, kind: 'inline', text: 'Get "it"] now', color: '#00FFA3' }) === `[methodepay url="${url}" type="inline" text="Get it now" color="#00ffa3"]`);
  check('C5', 'button text stays readable', inkOn('#00ffa3') === '#111111' && inkOn('#0f3b33') === '#ffffff');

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
