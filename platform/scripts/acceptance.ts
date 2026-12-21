/**
 * Acceptance suite for payment confirmations, notifications and the API.
 * Each check carries the requirement id from docs/acceptance-tests.md.
 *
 *   npm run seed          (once, on a local database)
 *   npm run acceptance
 *
 * It runs the real server code (service, buyer routes, API routes, Telegram
 * handler) against the local database, with a fake Telegram Bot API inside
 * this process. It refuses any database that is not on this machine, and
 * removes what it created when it ends.
 */
import './acceptance/server-only.cjs';
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
if (!LOCAL.has(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) {
  console.error('Refusing to run: DATABASE_URL must point at a local database (it writes test orders).');
  process.exit(1);
}
// Never reach real services from a test run.
process.env.TELEGRAM_API_URL = 'http://127.0.0.1:39881';
process.env.APP_URL = 'https://app.test';
delete process.env.R2_ACCESS_KEY_ID;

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
const section = (t: string) => console.log(`\n${t}`);

// ---- fake Telegram Bot API
type Call = { method: string; body: Record<string, any> };
const tg: Call[] = [];
let tgReply: (method: string) => { status: number; json: object } = () => ({ status: 200, json: { ok: true, result: {} } });
const tgServer = http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => (data += c));
  req.on('end', () => {
    const method = (req.url ?? '').split('/').pop() ?? '';
    tg.push({ method, body: data ? JSON.parse(data) : {} });
    const r = tgReply(method);
    res.writeHead(r.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(r.json));
  });
});

async function main() {
  await new Promise<void>((r) => tgServer.listen(39881, '127.0.0.1', r));

  const { prisma } = await import('../src/lib/db');
  const { encryptSecret } = await import('../src/lib/crypto');
  const { mintApiKey } = await import('../src/lib/api-keys');
  const svc = await import('../src/lib/confirmation/service');
  const { isPaymentId } = await import('../src/lib/confirmation/profile');
  const { loadMerchantContext } = await import('../src/lib/gateway/context');
  const { sendTelegram } = await import('../src/lib/notifier');
  const outbox = await import('../src/lib/notifications/outbox');
  const bot = await import('../src/lib/notifications/telegram-bot');
  const { webhookSecret } = await import('../src/lib/notifications/telegram-buttons');
  const payConfirm = await import('../src/app/api/pay/[nonce]/confirmation/route');
  const payStatus = await import('../src/app/api/pay/[nonce]/status/route');
  const payFiles = await import('../src/app/api/pay/[nonce]/files/route');
  const v1List = await import('../src/app/api/v1/confirmations/route');
  const v1Get = await import('../src/app/api/v1/confirmations/[id]/route');
  const v1Act = await import('../src/app/api/v1/confirmations/[id]/[action]/route');
  const v1Rules = await import('../src/app/api/v1/methods/[key]/confirmation/route');
  const tgRoute = await import('../src/app/api/telegram/[accountId]/route');

  const account = await prisma.account.findUnique({ where: { slug: 'atlas-digital' } });
  if (!account) throw new Error('Run `npm run seed` first: the suite uses the seeded demo store.');
  const product = await prisma.product.findFirstOrThrow({ where: { accountId: account.id, linkOnly: false } });
  const RUN = randomBytes(3).toString('hex').toUpperCase();
  const created = { orders: [] as string[], accounts: [] as string[], keys: [] as string[], endpoints: [] as string[] };

  const METHOD = 'bank_transfer';
  const CHAT = '5550001';
  const before = await prisma.notificationSettings.findUnique({ where: { accountId: account.id } });
  const profileBefore = await prisma.confirmationProfile.findFirst({ where: { accountId: account.id, methodKey: METHOD } });
  const startedAt = new Date();

  try {
    await prisma.notificationSettings.update({
      where: { accountId: account.id },
      data: { telegramBotTokenEnc: encryptSecret('111:ACCEPTANCE'), telegramChatId: CHAT, telegramApprovals: false },
    });
    const hook = await prisma.webhookEndpoint.create({
      data: { accountId: account.id, url: 'https://hooks.example.test/acceptance', secret: 'whsec_test', events: ['order.awaiting_verification', 'order.paid', 'order.cancelled'] },
    });
    created.endpoints.push(hook.id);

    const rw = await mintApiKey(account.id, `acceptance ${RUN}`, ['read', 'write']);
    const ro = await mintApiKey(account.id, `acceptance ro ${RUN}`, ['read']);
    created.keys.push(rw.id, ro.id);

    const api = (token?: string) => ({ authorization: token ? `Bearer ${token}` : '' });
    const req = (url: string, init: RequestInit & { json?: unknown } = {}) =>
      new Request(`https://app.test${url}`, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init.headers as Record<string, string>) },
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
      });

    let n = 0;
    const newOrder = async () => {
      const order = await prisma.order.create({
        data: {
          accountId: account.id,
          productId: product.id,
          ref: `ACC-${RUN}${++n}`,
          nonce: randomBytes(24).toString('base64url'),
          buyerName: 'Acceptance Buyer',
          buyerEmail: `acceptance-${RUN.toLowerCase()}-${n}@example.com`,
          amountCents: 4900,
          currency: 'USD',
          paymentMethod: METHOD,
        },
      });
      created.orders.push(order.id);
      // The payment page does this when the buyer first opens it.
      const c = (await svc.confirmationFor(order))!;
      return { order: (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })), c };
    };
    const submit = (nonce: string, fields: Record<string, string>, key = randomBytes(8).toString('hex')) =>
      payConfirm.POST(req(`/api/pay/${nonce}/confirmation`, { method: 'POST', json: { fields, idempotencyKey: key } }), { params: Promise.resolve({ nonce }) });
    const conf = (id: string) => prisma.paymentConfirmation.findUniqueOrThrow({ where: { id }, include: { order: true } });

    // ------------------------------------------------------------ rules
    section('Rules per payment method');
    const save = (rules: unknown, token = rw.token) =>
      v1Rules.PUT(req(`/api/v1/methods/${METHOD}/confirmation`, { method: 'PUT', headers: api(token), json: rules }), { params: Promise.resolve({ key: METHOD }) });
    const rulesA = {
      fields: [
        { key: 'reference', label: 'Bank reference', type: 'reference', required: true, help: '' },
        { key: 'paid_on', label: 'Payment date', type: 'date', required: false, help: '' },
      ],
      channels: { whatsapp: 'optional', email: 'off', telegram: 'off' },
      upload: 'off',
      rule: 'any',
      instructions: 'Acceptance run',
      expiryHours: 48,
      messageTemplate: '',
    };
    const r1 = await save(rulesA);
    const v1 = (await r1.json()).data;
    check('R1', 'saving rules makes a version', r1.status === 200 && v1.version >= 1, v1);
    const r2 = await save(rulesA);
    check('R2', 'saving the same rules again makes no new version', (await r2.json()).data.changed === false);
    const r3 = await save({ ...rulesA, fields: [], channels: { whatsapp: 'off', email: 'off', telegram: 'off' } });
    check('R3', 'rules that ask the buyer for nothing are refused', r3.status === 422 && (await r3.json()).error.code === 'invalid_rules');
    check('R4', 'a read-only key cannot change rules', (await save(rulesA, ro.token)).status === 403);
    const pinned = await newOrder();
    await save({ ...rulesA, instructions: 'Changed after the order started' });
    const pinnedNow = await conf(pinned.c.id);
    check('R5', 'a payment keeps the rules it started with', (pinnedNow.definition as any).instructions === 'Acceptance run', (pinnedNow.definition as any).instructions);
    await save(rulesA);

    // ------------------------------------------------------------ Payment ID
    section('Payment ID');
    const A = await newOrder();
    check('P1', 'every manual payment gets a 16-character Payment ID', !!A.order.paymentId && isPaymentId(A.order.paymentId) && A.order.paymentId.length === 16, A.order.paymentId);
    const byPid = await payStatus.GET(req(`/api/pay/${A.order.paymentId}/status`), { params: Promise.resolve({ nonce: A.order.paymentId! }) });
    check('P2', 'the Payment ID alone opens nothing for buyers', byPid.status === 404);
    const byNonce = await payStatus.GET(req(`/api/pay/${A.order.nonce}/status`), { params: Promise.resolve({ nonce: A.order.nonce }) });
    const st = await byNonce.json();
    check('P3', 'the secret link shows the buyer where things stand', byNonce.status === 200 && st.confirmation_status === 'AWAITING_SUBMISSION' && st.payment_id === A.order.paymentId, st);

    // ------------------------------------------------------------ buyer
    section('Buyer confirmation');
    const missing = await submit(A.order.nonce, { reference: '' });
    const missingBody = await missing.json();
    check('B1', 'a required field must be filled', missing.status === 422 && !!missingBody.fields?.reference, missingBody);
    await payConfirm.POST(req(`/api/pay/${A.order.nonce}/confirmation`, { method: 'POST', json: { channel: 'whatsapp' } }), { params: Promise.resolve({ nonce: A.order.nonce }) });
    const afterClick = await conf(A.c.id);
    check('B2', 'opening a channel is recorded as opened', afterClick.channelsOpened.includes('whatsapp'));
    check('B3', 'opening a channel never marks the order paid', afterClick.order.status !== 'PAID');
    const B = await newOrder();
    const key = 'idem-' + RUN;
    const s1 = await submit(B.order.nonce, { reference: `TRX-${RUN}-B` }, key);
    const s2 = await submit(B.order.nonce, { reference: `TRX-${RUN}-B` }, key);
    const s2b = await s2.json();
    const bNow = await conf(B.c.id);
    check('B4', 'submitting puts the payment in front of the merchant', s1.status === 200 && bNow.status === 'SUBMITTED');
    check('B5', 'the order waits for verification and is not paid', bNow.order.status === 'AWAITING_VERIFICATION');
    check('B6', 'the same submission sent twice is recorded once', s2b.duplicate === true && bNow.submission === 1, s2b);
    check('B7', 'the typed reference reaches the order', bNow.order.paymentReference === `TRX-${RUN}-B`, bNow.order.paymentReference);
    // Until the merchant opens it, the buyer may still correct it; after that it is locked.
    await svc.startReview(B.c.id, account.id, 'acceptance');
    const again = await submit(B.order.nonce, { reference: 'TRX-OTHER' });
    check('B8', 'once the merchant opens it, the buyer can no longer change it', again.status === 409 && (await conf(B.c.id)).status === 'UNDER_REVIEW');
    const uploadOff = await payFiles.POST(
      new Request(`https://app.test/api/pay/${B.order.nonce}/files`, { method: 'POST', body: (() => { const f = new FormData(); f.append('file', new Blob([new Uint8Array(32)]), 'r.png'); return f; })() }),
      { params: Promise.resolve({ nonce: B.order.nonce }) },
    );
    check('B9', 'without private storage, uploads are refused', uploadOff.status === 409);

    section('Expiry');
    const E = await newOrder();
    await prisma.paymentConfirmation.update({ where: { id: E.c.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const late = await submit(E.order.nonce, { reference: 'TRX-LATE' });
    check('X1', 'a submission after the deadline is refused', late.status === 410);
    check('X2', 'the confirmation shows as expired', (await conf(E.c.id)).status === 'EXPIRED');
    check('X3', 'an expired confirmation never marks the order paid', (await conf(E.c.id)).order.status !== 'PAID');

    // ------------------------------------------------------------ merchant
    section('Merchant decisions (API)');
    const act = (id: string, action: string, note?: string, token = rw.token) =>
      v1Act.POST(req(`/api/v1/confirmations/${id}/${action}`, { method: 'POST', headers: api(token), json: note === undefined ? {} : { note } }), { params: Promise.resolve({ id, action }) });
    check('M1', 'no key: 401', (await act(B.c.id, 'approve', undefined, '')).status === 401);
    check('M2', 'a read-only key cannot approve', (await act(B.c.id, 'approve', undefined, ro.token)).status === 403);
    const list = await (await v1List.GET(req('/api/v1/confirmations?status=UNDER_REVIEW', { headers: api(ro.token) }))).json();
    check('M3', 'the inbox lists payments under review', list.data.some((c: any) => c.id === B.c.id));
    const one = await (await v1Get.GET(req(`/api/v1/confirmations/${B.order.paymentId}`, { headers: api(ro.token) }), { params: Promise.resolve({ id: B.order.paymentId! }) })).json();
    check('M4', 'a confirmation can be fetched by Payment ID, with what the buyer sent', one.data?.id === B.c.id && one.data.fields?.[0]?.value === `TRX-${RUN}-B`, one);
    check('M5', 'amounts are in minor units', one.data?.amount === 4900, one.data?.amount);
    const ap = await act(B.c.id, 'approve', 'Seen in bank');
    const apNow = await conf(B.c.id);
    check('M6', 'approving marks the order paid', ap.status === 200 && apNow.status === 'APPROVED' && apNow.order.status === 'PAID');
    check('M7', 'the decision records who made it', apNow.decidedBy === `api:${rw.id.slice(0, 8)}` && !!apNow.decidedAt, apNow.decidedBy);
    await act(B.c.id, 'approve');
    check('M8', 'approving twice pays once', (await prisma.orderEvent.count({ where: { orderId: B.order.id, type: 'confirmation_approved' } })) === 1);
    check('M9', 'a paid order cannot be rejected', (await act(B.c.id, 'reject', 'too late')).status === 409);

    const C = await newOrder();
    await submit(C.order.nonce, { reference: `TRX-${RUN}-C` });
    check('M10', 'rejecting needs a reason', (await act(C.c.id, 'reject', '')).status === 400);
    const info = await act(C.c.id, 'request-information', 'Please send the bank receipt.');
    const cInfo = await conf(C.c.id);
    check('M11', 'asking for more reopens the form for the buyer', info.status === 200 && cInfo.status === 'INFO_REQUESTED' && cInfo.infoRequest === 'Please send the bank receipt.');
    const cStatus = await (await payStatus.GET(req(`/api/pay/${C.order.nonce}/status`), { params: Promise.resolve({ nonce: C.order.nonce }) })).json();
    check('M12', 'the buyer sees the question', cStatus.information_requested === 'Please send the bank receipt.');
    await submit(C.order.nonce, { reference: `TRX-${RUN}-C2` });
    const cAgain = await conf(C.c.id);
    check('M13', 'the buyer’s answer comes back as a second submission', cAgain.status === 'SUBMITTED' && cAgain.submission === 2, { status: cAgain.status, submission: cAgain.submission });
    await act(C.c.id, 'reject', 'Payment not found.');
    const cRej = await conf(C.c.id);
    check('M14', 'rejecting closes the confirmation and cancels the order', cRej.status === 'REJECTED' && cRej.order.status === 'CANCELLED');

    section('Isolation and fraud');
    const other = await prisma.account.create({ data: { name: `Acceptance other ${RUN}`, slug: `acceptance-${RUN.toLowerCase()}` } });
    created.accounts.push(other.id);
    const otherKey = await mintApiKey(other.id, 'other', ['read', 'write']);
    await prisma.account.update({ where: { id: other.id }, data: { planTier: 'PROFESSIONAL' } }).catch(() => {});
    const peek = await v1Get.GET(req(`/api/v1/confirmations/${A.c.id}`, { headers: api(otherKey.token) }), { params: Promise.resolve({ id: A.c.id }) });
    check('I1', 'another store cannot read this store’s confirmations', peek.status === 404 || peek.status === 401, peek.status);
    const steal = await act(A.c.id, 'approve', undefined, otherKey.token);
    check('I2', 'another store cannot approve them', steal.status === 404 || steal.status === 401, steal.status);
    const D = await newOrder();
    await submit(D.order.nonce, { reference: `TRX-${RUN}-B` });
    const dNow = await conf(D.c.id);
    check('F1', 'a reference already used on another order is flagged high risk', (dNow.order.riskScore ?? 0) >= 80, dNow.order.riskScore);

    section('Webhooks');
    const hooks = await prisma.webhookDelivery.findMany({ where: { endpointId: hook.id } });
    const sent = (ev: string, orderId: string) => hooks.some((h) => h.event === ev && (h.payload as any)?.id === orderId);
    check('W1', 'order.awaiting_verification when a buyer submits', sent('order.awaiting_verification', B.order.id));
    check('W2', 'order.paid when approved', sent('order.paid', B.order.id));
    check('W3', 'order.cancelled when rejected', sent('order.cancelled', C.order.id));

    // ------------------------------------------------------------ notifications
    section('Notification log');
    const ctx = await loadMerchantContext(account.id);
    const track = { accountId: account.id, event: 'store.alert', key: `acceptance:${RUN}` };
    tgReply = () => ({ status: 502, json: { ok: false, description: 'Bad Gateway' } });
    await sendTelegram(ctx, `<b>ACC ${RUN}</b>\nsecret-1234`, { track });
    let row = await prisma.notificationDelivery.findFirst({ where: { accountId: account.id, subject: `ACC ${RUN}` } });
    check('N1', 'every notification is logged', !!row);
    check('N2', 'a temporary failure is queued for retry', row?.status === 'retrying', row?.status);
    check('N3', 'a waiting message is stored encrypted', !!row?.payloadEnc && !row.payloadEnc.includes('secret-1234'));
    await sendTelegram(ctx, `<b>ACC ${RUN}</b>\nsecret-1234`, { track });
    check('N4', 'the same message is never logged or sent twice', (await prisma.notificationDelivery.count({ where: { accountId: account.id, subject: `ACC ${RUN}` } })) === 1);
    tgReply = () => ({ status: 200, json: { ok: true, result: {} } });
    await prisma.notificationDelivery.update({ where: { id: row!.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    await outbox.retryDueNotifications({ accountId: account.id });
    row = await prisma.notificationDelivery.findUnique({ where: { id: row!.id } });
    check('N5', 'it goes out on retry and its content is deleted', row?.status === 'sent' && row.payloadEnc === null, row?.status);
    tgReply = () => ({ status: 403, json: { ok: false, description: 'Forbidden: bot was blocked by the user' } });
    await sendTelegram(ctx, `<b>ACC ${RUN} blocked</b>`, { track: { ...track, key: `acceptance:${RUN}:b` } });
    const blocked = await prisma.notificationDelivery.findFirst({ where: { subject: `ACC ${RUN} blocked` } });
    check('N6', 'a refusal fails at once, with the reason', blocked?.status === 'failed' && !!blocked.lastError?.includes('blocked'), blocked);
    tgReply = () => ({ status: 200, json: { ok: true, result: {} } });

    section('Telegram approvals');
    const T = await newOrder();
    await prisma.notificationSettings.update({ where: { accountId: account.id }, data: { telegramApprovals: true } });
    tg.length = 0;
    await submit(T.order.nonce, { reference: `TRX-${RUN}-T` });
    const alert = tg.find((c) => c.method === 'sendMessage' && JSON.stringify(c.body.reply_markup ?? {}).includes(T.c.id));
    check('T1', 'the payment alert carries Approve and Reject buttons', !!alert, tg.map((c) => c.method));
    const tap = (data: string, from = Number(CHAT), chat = { id: Number(CHAT), type: 'private' }) =>
      bot.handleTelegramUpdate(account.id, { callback_query: { id: 'cb' + Math.random(), data, from: { id: from, username: 'owner' }, message: { message_id: 9, chat } } });
    await tap(`A:${T.c.id}`, 424242);
    check('T2', 'someone else tapping is refused', (await conf(T.c.id)).status === 'SUBMITTED');
    await tap(`A:${T.c.id}`, Number(CHAT), { id: -100777, type: 'supergroup' });
    check('T3', 'a tap from a group is refused', (await conf(T.c.id)).status === 'SUBMITTED');
    await tap(`a:${T.c.id}`);
    check('T4', 'the first tap only asks for confirmation', (await conf(T.c.id)).status === 'SUBMITTED');
    await tap(`A:${T.c.id}`);
    const tNow = await conf(T.c.id);
    check('T5', 'the confirming tap approves and the order is paid', tNow.status === 'APPROVED' && tNow.order.status === 'PAID' && tNow.decidedBy === 'telegram:@owner', tNow.decidedBy);
    const noSecret = await tgRoute.POST(new Request(`https://app.test/api/telegram/${account.id}`, { method: 'POST', body: '{}' }), { params: Promise.resolve({ accountId: account.id }) });
    const wrongSecret = await tgRoute.POST(
      new Request(`https://app.test/api/telegram/${account.id}`, { method: 'POST', body: '{}', headers: { 'x-telegram-bot-api-secret-token': webhookSecret(other.id) } }),
      { params: Promise.resolve({ accountId: account.id }) },
    );
    check('T6', 'the Telegram webhook refuses calls without this store’s secret', noSecret.status === 401 && wrongSecret.status === 401);
    await prisma.notificationSettings.update({ where: { accountId: account.id }, data: { telegramApprovals: false } });
    const U = await newOrder();
    await submit(U.order.nonce, { reference: `TRX-${RUN}-U` });
    await tap(`A:${U.c.id}`);
    check('T7', 'with approvals off, taps are refused', (await conf(U.c.id)).status === 'SUBMITTED');
  } finally {
    // Leave the store as it was.
    await prisma.notificationDelivery.deleteMany({ where: { accountId: account.id, OR: [{ subject: { contains: `ACC ${RUN}` } }, { recipient: { contains: `acceptance-${RUN.toLowerCase()}` } }] } });
    await prisma.order.deleteMany({ where: { id: { in: created.orders } } });
    await prisma.webhookEndpoint.deleteMany({ where: { id: { in: created.endpoints } } });
    await prisma.apiKey.deleteMany({ where: { id: { in: created.keys } } });
    await prisma.account.deleteMany({ where: { id: { in: created.accounts } } });
    if (before) {
      await prisma.notificationSettings.update({
        where: { accountId: account.id },
        data: { telegramBotTokenEnc: before.telegramBotTokenEnc, telegramChatId: before.telegramChatId, telegramApprovals: before.telegramApprovals },
      });
    }
    // Put the method's rules back as they were, without the versions this run added.
    if (!profileBefore) {
      await prisma.confirmationProfile.deleteMany({ where: { accountId: account.id, methodKey: METHOD } });
    } else {
      await prisma.confirmationProfile.update({ where: { id: profileBefore.id }, data: { currentVersionId: profileBefore.currentVersionId } });
      await prisma.confirmationProfileVersion.deleteMany({ where: { profileId: profileBefore.id, createdAt: { gte: startedAt } } });
    }
    tgServer.close();
    await prisma.$disconnect();
  }

  console.log(`\n${passed} passed, ${failed.length} failed`);
  if (failed.length) {
    for (const f of failed) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
