/**
 * Acceptance suite for what the December 2026 security check found.
 *
 *   npm run seed                  (once, on a local database)
 *   npm run acceptance:security
 *
 * Uses the real code and a local database. PayPal is replaced by answers held
 * in this file, so nothing leaves the machine. Refuses any database that is
 * not on this machine, and removes what it created.
 */
import './acceptance/server-only.cjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { visitor } = require('./acceptance/next-headers.cjs') as { visitor: { jar: Map<string, string>; headers: Headers } };
import dns from 'node:dns';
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
  if (ok) passed++;
  else failed.push(`${id} ${name}`);
  console.log(ok ? `  ok    ${id}  ${name}` : `  FAIL  ${id}  ${name}  ${JSON.stringify(detail)}`);
}

// ---------------------------------------------------------------- a pretend PayPal
type Held = { custom: string; value: string; currency: string; status: string; captured: boolean };
const paypal = new Map<string, Held>();
let readable = true;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  if (!/paypal\.com$/.test(url.host)) throw new Error(`The suite must not reach ${url.host}`);
  if (url.pathname.endsWith('/token')) return Response.json({ access_token: 't' });
  if (url.pathname === '/v2/checkout/orders') {
    const unit = JSON.parse(String(init?.body)).purchase_units[0];
    const id = `PP${randomBytes(4).toString('hex')}`;
    paypal.set(id, { custom: unit.custom_id, value: unit.amount.value, currency: unit.amount.currency_code, status: 'COMPLETED', captured: false });
    return Response.json({ id, links: [{ rel: 'approve', href: 'https://www.paypal.com/x' }] });
  }
  const held = paypal.get(url.pathname.split('/')[4]);
  if (!held) return Response.json({ message: 'not found' }, { status: 404 });
  if (init?.method === 'POST') {
    if (held.captured) return Response.json({ details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }, { status: 422 });
    held.captured = true;
    return Response.json({ status: 'COMPLETED' });
  }
  if (!readable) return new Response('', { status: 500 });
  return Response.json({
    purchase_units: [{ custom_id: held.custom, payments: { captures: held.captured ? [{ id: 'CAP1', status: held.status, custom_id: held.custom, amount: { value: held.value, currency_code: held.currency } }] : [] } }],
  });
}) as typeof fetch;

/** Runs an action; a redirect comes back as where it went. */
async function act(run: () => Promise<unknown>): Promise<{ to?: string; error?: string }> {
  try {
    return ((await run()) ?? {}) as { error?: string };
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? '';
    if (digest.startsWith('NEXT_REDIRECT')) return { to: digest.split(';')[2] };
    throw error;
  }
}
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

async function main() {
  const { prisma } = await import('../src/lib/db');
  const { createOrder, markPaid, markRefunded } = await import('../src/lib/orders');
  const { provisionAccountDefaults, loadMerchantContext } = await import('../src/lib/gateway/context');
  const { initiatePaypal } = await import('../src/lib/gateway/providers/paypal');
  const { prepareConfigForStorage, readConfig } = await import('../src/lib/gateway/config');
  const paypalReturn = await import('../src/app/api/webhooks/paypal/route');
  const { cleanHtml, cleanCss } = await import('../src/lib/html');
  const { safeHref } = await import('../src/lib/safe-href');
  const { isPublicIp, isPrivateHost, postPublic } = await import('../src/lib/public-post');
  const auth = await import('../src/app/(auth)/actions');
  const portal = await import('../src/app/my/[account]/actions');
  const { buyerFor, startBuyerSession } = await import('../src/lib/buyer-session');
  const { hashPassword } = await import('../src/lib/auth');
  const { checkSecondFactor } = await import('../src/lib/two-factor');
  const { encryptSecret } = await import('../src/lib/crypto');
  const { generateTotpSecret } = await import('../src/lib/totp');
  const { pruneAttempts } = await import('../src/lib/throttle');

  const RUN = randomBytes(4).toString('hex');
  const account = await prisma.account.create({ data: { name: `Security ${RUN}`, slug: `security-${RUN}`, planTier: 'PROFESSIONAL' } });
  await provisionAccountDefaults(account.id, 'Security');
  await prisma.paymentMethodConfig.create({
    data: { accountId: account.id, key: 'paypal', enabled: true, config: prepareConfigForStorage('paypal', { clientId: 'c', clientSecret: 's' }, null) as object },
  });
  const cheap = await prisma.product.create({ data: { accountId: account.id, name: 'Cheap', slug: `cheap-${RUN}`, priceCents: 100, currency: 'USD' } });
  const dear = await prisma.product.create({ data: { accountId: account.id, name: 'Dear', slug: `dear-${RUN}`, priceCents: 50_000, currency: 'USD' } });
  const newOrder = (product: typeof cheap, buyerEmail = `b-${randomBytes(3).toString('hex')}@example.com`) =>
    createOrder({ accountId: account.id, product, buyerName: 'Amina', buyerEmail, paymentMethod: 'paypal' });
  const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
  const start = async (product: typeof cheap) => {
    const order = await newOrder(product);
    const row = await prisma.paymentMethodConfig.findFirst({ where: { accountId: account.id, key: 'paypal' } });
    await initiatePaypal({ order, product, ctx: await loadMerchantContext(account.id), config: readConfig(row, 'paypal'), origin: 'https://app.test', home: 'https://app.test' } as never);
    const meta = (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).meta as { paypal: { orderId: string } };
    return { order, id: meta.paypal.orderId };
  };
  const back = (nonce: string, token = '') => paypalReturn.GET(new Request(`https://app.test/api/webhooks/paypal?order=${nonce}&token=${token}`));
  const user = await prisma.user.create({ data: { email: `owner-${RUN}@example.com`, name: 'O', passwordHash: await hashPassword('a right password') } });

  try {
    console.log('\nPayPal');
    const p1 = await start(cheap);
    await back(p1.order.nonce);
    check('S1', 'a real payment still pays its order', (await status(p1.order.id)) === 'PAID');
    const p2 = await newOrder(dear);
    await back(p2.nonce, p1.id);
    check('S2', 'the $1 payment cannot be reused for a $500 order', (await status(p2.id)) === 'PENDING', await status(p2.id));
    const p3 = await start(dear);
    await prisma.order.update({ where: { id: p3.order.id }, data: { meta: { paypal: { orderId: p1.id } } } });
    await back(p3.order.nonce);
    check('S3', 'nor when it is recorded on that order', (await status(p3.order.id)) === 'PENDING');
    const p4 = await start(dear);
    paypal.get(p4.id)!.value = '1.00';
    await back(p4.order.nonce);
    check('S4', 'less than the total goes to a person, not to delivery', (await status(p4.order.id)) === 'AWAITING_VERIFICATION');
    const p5 = await start(dear);
    paypal.get(p5.id)!.status = 'PENDING';
    await back(p5.order.nonce);
    check('S5', 'so does a payment PayPal is holding', (await status(p5.order.id)) === 'AWAITING_VERIFICATION');
    const p6 = await start(dear);
    readable = false;
    await back(p6.order.nonce);
    readable = true;
    check('S6', 'and one PayPal cannot be asked about', (await status(p6.order.id)) === 'AWAITING_VERIFICATION');
    await markRefunded(p1.order.id, { notify: false });
    await back(p1.order.nonce);
    check('S7', 'a refunded order is not delivered again by coming back', (await status(p1.order.id)) === 'REFUNDED');

    console.log('\nTest mode');
    const { resolveMethods, incompleteMethods } = await import('../src/lib/gateway/resolve');
    const { initiate } = await import('../src/lib/gateway/initiate');
    const stripeHook = await import('../src/app/api/webhooks/stripe/route');
    const { default: Stripe } = await import('stripe');
    const where = { accountId_key: { accountId: account.id, key: 'paypal' } };
    const shown = async () => resolveMethods(await loadMerchantContext(account.id), dear).map((m) => m.key);
    const setPaypal = (sandbox: boolean) =>
      prisma.paymentMethodConfig.update({ where, data: { config: prepareConfigForStorage('paypal', { clientId: 'c', clientSecret: 's', sandbox }, null) as object } });
    check('T1', 'live PayPal is offered to buyers', (await shown()).includes('paypal'));
    const before = await start(dear);
    await setPaypal(true);
    const waiting = incompleteMethods(await loadMerchantContext(account.id)).find((m) => m.key === 'paypal');
    check('T2', 'sandbox PayPal is not, and the merchant is told why', !(await shown()).includes('paypal') && waiting?.testMode === true && /sandbox/.test(waiting.hint), waiting);
    const late = await newOrder(dear);
    const tried = await initiate({ order: late, product: dear, ctx: await loadMerchantContext(account.id), methodKey: 'paypal', origin: 'https://app.test', home: 'https://app.test' });
    check('T3', 'a page left open cannot start one either', tried.kind === 'error', tried);
    const asked = paypal.get(before.id)!.captured;
    await back(before.order.nonce);
    check('T4', 'coming back from the sandbox never pays an order', (await status(before.order.id)) === 'PENDING' && paypal.get(before.id)!.captured === asked, await status(before.order.id));
    check('T5', 'and the order says so', (await prisma.orderEvent.count({ where: { orderId: before.order.id, type: 'capture_failed', note: { contains: 'sandbox' } } })) === 1);
    await setPaypal(false);
    await back(before.order.nonce);
    check('T6', 'once live, PayPal works again', (await shown()).includes('paypal') && (await status(before.order.id)) === 'PAID');
    const hookSecret = `whsec_${RUN}`;
    const setStripe = (secretKey: string) => {
      const config = prepareConfigForStorage('stripe', { secretKey, webhookSecret: hookSecret }, null) as object;
      return prisma.paymentMethodConfig.upsert({ where: { accountId_key: { accountId: account.id, key: 'stripe' } }, create: { accountId: account.id, key: 'stripe', enabled: true, config }, update: { enabled: true, config } });
    };
    // Built from parts so that no scanner takes them for real keys.
    await setStripe(['sk', 'test', RUN].join('_'));
    const hiddenStripe = !(await shown()).includes('stripe');
    await setStripe(['sk', 'live', RUN].join('_'));
    check('T7', 'a Stripe test key is hidden from buyers, a live one is not', hiddenStripe && (await shown()).includes('stripe'));
    const card = await newOrder(dear);
    const signed = async (id: string, livemode: boolean) => {
      const payload = JSON.stringify({ id: `evt_${RUN}_${id}`, object: 'event', livemode, type: 'checkout.session.completed', data: { object: { payment_status: 'paid', payment_intent: `pi_${RUN}_${id}`, metadata: { methodepay_order: card.id, methodepay_account: account.id } } } });
      const header = new Stripe('sk_x').webhooks.generateTestHeaderString({ payload, secret: hookSecret });
      return (await stripeHook.POST(new Request('https://app.test', { method: 'POST', headers: { 'stripe-signature': header }, body: payload }))).status;
    };
    const fake = await signed('t', false);
    check('T8', 'a signed Stripe test payment does not pay an order', fake === 200 && (await status(card.id)) === 'PENDING', await status(card.id));
    await signed('l', true);
    check('T9', 'a real one does', (await status(card.id)) === 'PAID');

    console.log('\nWhat a store writes');
    const nasty = '<b onclick="x()">Hi</b><script>x()</script><img src=x onerror=x()><a href="javascript:x()">a</a><svg onload=x()></svg><iframe src="https://e.test"></iframe><p style="position:fixed;color:red">t</p>';
    const clean = cleanHtml(nasty);
    check('H1', 'scripts, event handlers, frames and overlays are removed', !/script|onerror|onclick|onload|svg|iframe|position/i.test(clean) && clean.includes('<b>Hi</b>') && clean.includes('color:red'), clean);
    check('H2', 'plain text and ordinary formatting stay as they were', cleanHtml('Line 1\nLine 2 <strong>x</strong> <a href="https://e.test">l</a>').startsWith('Line 1\nLine 2 <strong>x</strong> <a href="https://e.test"'));
    check('H3', 'CSS cannot close its tag', !/<\//.test(cleanCss('a{}</style><script>x()</script>')) && cleanCss('.a > .b { color: red }') === '.a > .b { color: red }');
    check('H4', 'only web links are links', ['javascript:x()', ' JaVa\tScript:x()', 'data:text/html,x', 'vbscript:x'].every((u) => safeHref(u) === null) && safeHref('https://e.test/a?b=1') === 'https://e.test/a?b=1');

    console.log('\nWebhook addresses');
    const inside = ['127.0.0.1', '10.1.2.3', '172.18.0.2', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::'];
    check('N1', 'every private range is known', inside.every((ip) => !isPublicIp(ip)) && ['8.8.8.8', '172.32.0.1', '2606:4700::1111'].every(isPublicIp), inside.filter(isPublicIp));
    check('N2', 'names on our own network are refused', ['localhost', 'orbit-worker', 'db.internal', '[::1]', '[::ffff:7f00:1]', '10.0.0.1'].every(isPrivateHost) && !isPrivateHost('hooks.example.com'));
    const real = dns.lookup;
    let answer = [{ address: '127.0.0.1', family: 4 }];
    (dns as { lookup: unknown }).lookup = (_h: string, _o: unknown, cb: (e: null, a: typeof answer) => void) => cb(null, answer);
    const send = () => postPublic('https://hooks.example.com/x', '{}', {}, { timeoutMs: 3_000 }).then(() => 'sent', (e: Error) => e.message);
    const single = await send();
    answer = [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }];
    const mixed = await send();
    (dns as { lookup: unknown }).lookup = real;
    check('N3', 'a public name that points inside is refused when it is sent to', [single, mixed].every((m) => /not reachable from the internet/.test(m)), [single, mixed]);

    console.log('\nSign-in');
    const from = (ip: string) => visitor.headers.set('x-forwarded-for', ip);
    const signIn = (password: string, email = user.email) => act(() => auth.signInAction(undefined, form({ email, password })));
    from('203.0.113.1');
    const wrong = await Promise.all(Array.from({ length: 14 }, () => signIn('wrong')));
    const refused = wrong.filter((r) => /Too many/.test(r.error ?? '')).length;
    check('L1', 'after ten wrong passwords, guesses are refused, also when sent together', refused >= 4, refused);
    check('L2', 'even the right one, from there', /Too many/.test((await signIn('a right password')).error ?? ''));
    from('203.0.113.2');
    check('L3', 'the owner, elsewhere, still gets in', (await signIn('a right password')).to === '/dashboard');
    const [none, bad] = [await signIn('x', `nobody-${RUN}@example.com`), await signIn('x')];
    check('L4', 'an unknown email reads like a wrong password', Boolean(none.error) && none.error === bad.error, [none, bad]);

    await prisma.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpSecretEnc: encryptSecret(generateTotpSecret()) } });
    const codes = await Promise.all(Array.from({ length: 12 }, () => checkSecondFactor(user.id, 'not-a-code')));
    const locked = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    check('L5', 'twelve codes at once use up five tries, then it locks', codes.every((c) => !c.ok) && Boolean(locked.totpLockedUntil && locked.totpLockedUntil > new Date()), codes);

    console.log('\nBuyer pages');
    const victim = `victim-${RUN}@example.com`;
    const theirs = await newOrder(dear, victim);
    await markPaid(theirs.id, { actor: 'test' });
    const planted = await newOrder(cheap, victim);
    from('203.0.113.3');
    await act(() => portal.signInWithOrderAction(undefined, form({ store: account.slug, ref: planted.ref, email: victim })));
    const seen = await buyerFor(account.id);
    check('B1', "an order placed with somebody's email opens that order only", seen?.orderId === planted.id, seen);
    await startBuyerSession(account.id, victim, '*');
    check("B2", 'the emailed link opens all of them', (await buyerFor(account.id))?.orderId === null);
    const guesses: { error?: string }[] = [];
    for (let i = 0; i < 22; i += 1) guesses.push(await act(() => portal.signInWithOrderAction(undefined, form({ store: account.slug, ref: `MP-${i}`, email: victim }))));
    check('B3', 'references cannot be guessed at speed', /Too many/.test(guesses[21].error ?? '') && /No order/.test(guesses[0].error ?? ''));

    console.log('\nClosed doors');
    const chainHook = await import('../src/app/api/webhooks/blockchain/route');
    check('D1', 'the unused blockchain webhook accepts nothing', (await chainHook.POST()).status === 404);
    const rows = await prisma.processedEvent.findMany({ where: { source: { startsWith: 'try:' } } });
    check('D2', 'attempts are kept without the email or address', rows.length > 0 && !JSON.stringify(rows).includes('@') && !JSON.stringify(rows).includes('203.0.113'));
    await prisma.processedEvent.updateMany({ where: { source: { startsWith: 'try:' } }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    await prisma.processedEvent.create({ data: { source: 'stripe', externalId: `keep-${RUN}`, createdAt: new Date(Date.now() - 9 * 86_400_000) } });
    await pruneAttempts();
    check('D3', 'and thrown away after a day, payment events never', (await prisma.processedEvent.count({ where: { source: { startsWith: 'try:' } } })) === 0 && (await prisma.processedEvent.count({ where: { externalId: `keep-${RUN}` } })) === 1);
  } finally {
    await prisma.processedEvent.deleteMany({ where: { OR: [{ externalId: `keep-${RUN}` }, { source: { startsWith: 'try:' } }] } });
    await prisma.order.deleteMany({ where: { accountId: account.id } });
    await prisma.product.deleteMany({ where: { accountId: account.id } });
    await prisma.account.deleteMany({ where: { id: account.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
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
