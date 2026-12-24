/**
 * Acceptance suite for checkout protection: email codes, device checks, the
 * phone blocklist, refund rules, disputes and payment-link limits.
 *
 *   npm run seed                      (once, on a local database)
 *   npm run acceptance:protection
 *
 * Runs the real routes against the local database, with a tiny mail server
 * inside this process. Refuses any database that is not on this machine, and
 * removes what it created when it ends.
 */
import './acceptance/server-only.cjs';
import './acceptance/next-headers.cjs';
import net from 'node:net';
import { randomBytes } from 'node:crypto';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
if (!LOCAL.has(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) {
  console.error('Refusing to run: DATABASE_URL must point at a local database (it writes test orders).');
  process.exit(1);
}
// Never reach real services from a test run.
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '39825';
process.env.SMTP_USER = '';
process.env.SMTP_SECURE = 'false';
process.env.APP_URL = 'https://app.test';
process.env.CHECKOUT_URL = 'https://pay.test';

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

// ---- just enough SMTP to receive a message
const mails: string[] = [];
const smtp = net.createServer((socket) => {
  let inData = false;
  let body = '';
  let buffer = '';
  socket.on('error', () => {});
  socket.write('220 test\r\n');
  socket.on('data', (chunk) => {
    buffer += chunk.toString();
    for (let i = buffer.indexOf('\r\n'); i >= 0; i = buffer.indexOf('\r\n')) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (inData) {
        if (line === '.') {
          inData = false;
          mails.push(body);
          body = '';
          socket.write('250 ok\r\n');
        } else body += line + '\n';
      } else if (line.toUpperCase() === 'DATA') {
        inData = true;
        socket.write('354 go\r\n');
      } else if (line.toUpperCase() === 'QUIT') socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
});
const lastCode = (to: string) =>
  [...mails].reverse().find((m) => m.includes(`To: ${to}`) && /Subject: \d{6} is your/.test(m))?.match(/Subject: (\d{6})/)?.[1] ?? '';

async function main() {
  await new Promise<void>((r) => smtp.listen(39825, '127.0.0.1', r));
  const { NextRequest } = await import('next/server');
  const { default: Stripe } = await import('stripe');
  const { prisma } = await import('../src/lib/db');
  const { encryptSecret } = await import('../src/lib/crypto');
  const { mintApiKey } = await import('../src/lib/api-keys');
  const { markPaid } = await import('../src/lib/orders');
  const { createPaymentLink, linkOpenForCheckout } = await import('../src/lib/payment-links');
  const { fraudSettings } = await import('../src/lib/fraud/assess');
  const { emailToken, emailTokenValid, pruneCheckoutCodes } = await import('../src/lib/checkout-code');
  const { disputeState } = await import('../src/lib/disputes');
  const checkoutRoute = await import('../src/app/api/checkout/route');
  const verifyRoute = await import('../src/app/api/checkout/verify/route');
  const stripeRoute = await import('../src/app/api/webhooks/stripe/route');
  const refundRoute = await import('../src/app/api/v1/orders/[ref]/refund/route');

  const account = await prisma.account.findUnique({ where: { slug: 'atlas-digital' } });
  if (!account) throw new Error('Run `npm run seed` first: the suite uses the seeded demo store.');
  const RUN = randomBytes(4).toString('hex');
  const mail = (n: string) => `${n}-${RUN}@example.com`;
  const before = await prisma.notificationSettings.findUniqueOrThrow({ where: { accountId: account.id } });
  const stripeBefore = await prisma.paymentMethodConfig.findUnique({ where: { accountId_key: { accountId: account.id, key: 'stripe' } } });
  const startedAt = new Date();
  const setRules = (fraud: object) => prisma.notificationSettings.update({ where: { accountId: account.id }, data: { fraud } });

  const product = await prisma.product.create({
    data: { accountId: account.id, name: 'Protection test', slug: `protect-${RUN}`, priceCents: 15_000, currency: 'USD', active: true },
  });

  let ipN = 0;
  const post = async (handler: (r: any) => Promise<Response>, body: object, o: { ip?: string; cookie?: string } = {}) => {
    const res = await handler(
      new NextRequest('https://pay.test/api/checkout', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': o.ip ?? `198.51.100.${(ipN += 1)}`,
          'user-agent': 'ProtectionSuite/1.0',
          ...(o.cookie ? { cookie: o.cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
    return { status: res.status, json: (await res.json()) as any, cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] };
  };
  const buy = (email: string, extra: object = {}, o = {}) =>
    post(checkoutRoute.POST, { productId: product.id, paymentMethod: 'whatsapp', buyerName: 'Amina Khalil', buyerEmail: email, buyerCountry: 'MA', ...extra }, o);
  const ask = (email: string, code?: string, o = {}) => post(verifyRoute.POST, { productId: product.id, email, ...(code ? { code } : {}) }, o);
  const orderOf = (email: string) => prisma.order.findFirst({ where: { accountId: account.id, buyerEmail: email }, include: { events: true }, orderBy: { createdAt: 'desc' } });

  try {
    console.log('\nEmail codes');
    await setRules({});
    check('V1', 'off by default: checkout goes straight through', (await buy(mail('v1'))).status === 200);
    check('V2', 'a store that does not use codes cannot be made to send any', (await ask(mail('v2'))).status === 404);
    await setRules({ verifyEmail: true, verifyAboveCents: 10_000 });
    const v = mail('v3');
    const first = await buy(v);
    check('V3', 'a large order is held until the email is confirmed', first.status === 403 && first.json.verifyEmail === true, first);
    check('V4', 'no order exists yet', (await orderOf(v)) === null);
    check('V5', 'a code is emailed', (await ask(v)).status === 200 && /^\d{6}$/.test(lastCode(v)), mails.at(-1) ?? 'no mail');
    check('V6', 'asking again at once is refused', (await ask(v)).status === 429);
    const code = lastCode(v);
    const wrong = code === '000000' ? '000001' : '000000';
    check('V7', 'a wrong code is refused', (await ask(v, wrong)).status === 400);
    const good = await ask(v, code);
    check('V8', 'the right code returns a token', good.status === 200 && typeof good.json.token === 'string', good);
    check('V9', 'a code works once', (await ask(v, code)).status === 400);
    check('V10', 'the token does not work for another email', (await buy(mail('other'), { emailToken: good.json.token })).status === 403);
    check('V11', 'a made-up token is refused', (await buy(v, { emailToken: `${Date.now() + 1e6}.abc` })).status === 403);
    const bought = await buy(v, { emailToken: good.json.token });
    const vOrder = await orderOf(v);
    check('V12', 'the confirmed buyer reaches payment', bought.status === 200 && Boolean(bought.json.url), bought);
    check('V13', 'the order records the confirmed email', Boolean(vOrder?.events.some((e) => e.type === 'email_verified')));
    check('V14', 'an expired token is refused', !emailTokenValid(emailToken(account.id, v, Date.now() - 2 * 3_600_000), account.id, v));
    const brute = mail('brute');
    await ask(brute);
    const real = lastCode(brute);
    const guesses = await Promise.all(Array.from({ length: 12 }, (_, i) => ask(brute, String((Number(real) + 1 + i) % 1_000_000).padStart(6, '0'))));
    check('V15', 'five guesses at most, even in parallel', guesses.filter((g) => g.status === 400).length === 5, guesses.map((g) => g.status));
    check('V16', 'then even the right code is refused', (await ask(brute, real)).status === 429);
    const stored = await prisma.checkoutCode.findFirst({ where: { email: brute } });
    check('V17', 'only a hash of the code is stored', Boolean(stored) && !JSON.stringify(stored).includes(real));
    await setRules({ verifyEmail: true, verifyAboveCents: 1_000_000 });
    check('V18', 'below the amount, a low-risk order passes', (await buy(mail('v18'))).status === 200);
    check('V19', 'below the amount, a risky order is still held', (await buy(`x${RUN}@mailinator.com`, { buyerName: 'asdf' })).json.verifyEmail === true);
    const host = process.env.SMTP_HOST;
    process.env.SMTP_HOST = '';
    await setRules({ verifyEmail: true, verifyAboveCents: 0 });
    check('V20', 'with no mail server the step is skipped, not a dead end', (await buy(mail('v20'))).status === 200);
    process.env.SMTP_HOST = host;
    await prisma.checkoutCode.updateMany({ where: { email: brute }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    await pruneCheckoutCodes();
    check('V21', 'old codes are pruned', (await prisma.checkoutCode.count({ where: { email: brute } })) === 0);

    console.log('\nDevices and the blocklist');
    await setRules({ velocityPerHour: 3 });
    let jar = '';
    for (let i = 0; i < 3; i += 1) jar = (await buy(mail(`dev${i}`), {}, jar ? { cookie: jar } : {})).cookie || jar;
    await buy(mail('dev3'), {}, { cookie: jar });
    const codes = (o: any) => ((o?.meta?.risk?.reasons ?? []) as { code: string }[]).map((r) => r.code);
    check('D1', 'the 4th checkout from one browser is flagged, whatever the email and IP', codes(await orderOf(mail('dev3'))).includes('velocity_device'));
    check('D2', 'a fresh browser is not', !codes(await orderOf(mail('v18'))).includes('velocity_device'));
    const dev = await orderOf(mail('dev3'));
    check('D3', 'the order keeps the browser and a hash, not the cookie', dev?.buyerUserAgent === 'ProtectionSuite/1.0' && !jar.includes(dev!.deviceHash!));
    await setRules({ blocklist: ['+212 600-123456'] });
    check('D4', 'a blocked phone number is refused, however it is typed', (await buy(mail('ph'), { buyerPhone: '0600 123 456' })).status === 403);
    check('D5', 'another phone number is fine', (await buy(mail('ph2'), { buyerPhone: '+212600123457' })).status === 200);

    console.log('\nRefund rules');
    const key = await mintApiKey(account.id, `protect-${RUN}`, ['read', 'write']);
    const refund = async (ref: string, body: object = {}) => {
      const res = await refundRoute.POST(
        new Request('https://app.test', { method: 'POST', headers: { authorization: `Bearer ${key.token}` }, body: JSON.stringify(body) }),
        { params: Promise.resolve({ ref }) },
      );
      return { status: res.status, json: (await res.json()) as any };
    };
    const serial = mail('serial');
    const refs: string[] = [];
    await setRules({});
    for (let i = 0; i < 3; i += 1) {
      await buy(serial);
      const o = (await orderOf(serial))!;
      await markPaid(o.id, { txid: `t-${RUN}-${i}` });
      refs.push(o.ref);
    }
    await setRules({ refundWaitHours: 24 });
    const early = await refund(refs[0]);
    check('F1', 'too early: refused with the reason', early.status === 409 && early.json.error.code === 'refund_rule', early);
    check('F2', 'nothing changed', (await prisma.order.findUnique({ where: { ref: refs[0] } }))?.status === 'PAID');
    await prisma.order.updateMany({ where: { ref: { in: refs } }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    check('F3', 'after the wait it goes through', (await refund(refs[0])).status === 200);
    await setRules({ refundMax: 1 });
    check('F4', 'over the buyer limit: refused', (await refund(refs[1])).status === 409);
    await setRules({ refundMax: 2, refundAutoBlock: true });
    check('F5', 'reaching the limit blocklists the buyer', (await refund(refs[1])).status === 200 && (await fraudSettings(account.id)).blocklist.includes(serial));
    check('F6', 'other rules survive the automatic block', (await fraudSettings(account.id)).refundMax === 2);
    check('F7', 'override goes ahead', (await refund(refs[2], { override: true })).status === 200);
    check('F8', 'refunding again is still harmless', (await refund(refs[2])).status === 200);

    console.log('\nDisputes');
    await setRules({});
    const secret = `whsec_${RUN}`;
    const config = { secretKey: encryptSecret('sk_test_protection'), webhookSecret: encryptSecret(secret) };
    await prisma.paymentMethodConfig.upsert({
      where: { accountId_key: { accountId: account.id, key: 'stripe' } },
      create: { accountId: account.id, key: 'stripe', enabled: true, config },
      update: { config },
    });
    await buy(mail('disp'));
    const d = (await orderOf(mail('disp')))!;
    const intent = `pi_${RUN}`;
    await prisma.order.update({ where: { id: d.id }, data: { paymentMethod: 'stripe' } });
    await markPaid(d.id, { txid: intent });
    const stripe = new Stripe('sk_test_protection');
    const hook = async (id: string, type: string, object: object, signWith = secret) => {
      const payload = JSON.stringify({ id: `evt_${RUN}_${id}`, object: 'event', type, data: { object } });
      const res = await stripeRoute.POST(
        new Request('https://app.test', {
          method: 'POST',
          headers: { 'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload, secret: signWith }) },
          body: payload,
        }),
      );
      return { status: res.status, json: (await res.json()) as any };
    };
    const dispute = { id: 'dp_1', payment_intent: intent, reason: 'product_not_received', amount: 15_000, currency: 'usd', status: 'needs_response', metadata: {}, evidence_details: { due_by: 1_900_000_000 } };
    const state = async () => disputeState(await prisma.orderEvent.findMany({ where: { orderId: d.id } }));
    check('C1', 'a forged dispute is refused', (await hook('a', 'charge.dispute.created', dispute, 'whsec_wrong')).status === 400 && (await state()) === null);
    const mailed = mails.length;
    await hook('b', 'charge.dispute.created', dispute);
    const open = await state();
    check('C2', 'a Stripe dispute lands on the order with reason, amount and deadline', /product not received.*\$150\.00.*Respond by 2030/.test(open?.note ?? ''), open);
    check('C3', 'the merchant is told', mails.slice(mailed).some((m) => /Dispute opened/.test(m)));
    await hook('b', 'charge.dispute.created', dispute);
    check('C4', 'a repeated event is recorded once', (await prisma.orderEvent.count({ where: { orderId: d.id, type: 'dispute_opened' } })) === 1);
    check('C5', 'the order stays paid', (await prisma.order.findUnique({ where: { id: d.id } }))?.status === 'PAID');
    await hook('c', 'charge.dispute.closed', { ...dispute, status: 'won' });
    check('C6', 'the result closes it', /won/.test((await state())?.outcome ?? ''));
    check('C7', 'a dispute about an unknown payment is ignored', (await hook('d', 'charge.dispute.created', { ...dispute, payment_intent: 'pi_unknown' })).status === 200);

    console.log('\nPayment links');
    const link = await createPaymentLink(account.id, {
      title: `Limited ${RUN}`, description: null, amountCents: 500, currency: 'USD', methods: [], customerName: null, customerEmail: null,
      externalId: null, metadata: {}, backUrl: null, singleUse: false, maxUses: 2, expiresAt: null,
    });
    for (let i = 0; i < 2; i += 1) {
      check(`L${i + 1}`, `open with ${i} of 2 payments`, (await linkOpenForCheckout(link)).open);
      await buy(mail(`l${i}`), { productId: link.productId });
      await markPaid((await orderOf(mail(`l${i}`)))!.id, {});
    }
    const over = await buy(mail('l3'), { productId: link.productId });
    check('L3', 'closed after 2 payments', over.status === 410 && /maximum number/.test(over.json.error), over);
  } finally {
    const ids = { accountId: account.id, createdAt: { gte: startedAt } };
    const links = await prisma.paymentLink.findMany({ where: ids, select: { productId: true } });
    const products = [product.id, ...links.map((l) => l.productId)];
    await prisma.order.deleteMany({ where: { productId: { in: products } } });
    await prisma.product.deleteMany({ where: { id: { in: products } } });
    await prisma.checkoutCode.deleteMany({ where: ids });
    await prisma.notificationDelivery.deleteMany({ where: ids });
    await prisma.apiKey.deleteMany({ where: { accountId: account.id, name: `protect-${RUN}` } });
    await prisma.processedEvent.deleteMany({ where: { externalId: { startsWith: `evt_${RUN}` } } });
    await prisma.notificationSettings.update({ where: { accountId: account.id }, data: { fraud: before.fraud as object } });
    if (stripeBefore) await prisma.paymentMethodConfig.update({ where: { id: stripeBefore.id }, data: { config: stripeBefore.config as object } });
    else await prisma.paymentMethodConfig.deleteMany({ where: { accountId: account.id, key: 'stripe' } });
    const left = await prisma.order.count({ where: { productId: { in: products } } });
    check('Z1', 'the suite cleaned up after itself', left === 0);
    await prisma.$disconnect();
    smtp.close();
  }

  console.log(`\n${passed} passed, ${failed.length} failed`);
  for (const f of failed) console.log(`  - ${f}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
