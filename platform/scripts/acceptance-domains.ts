/**
 * Acceptance suite for stores' own checkout domains.
 *
 *   npm run acceptance:domains
 *
 * Uses the real code and a local database. DNS, the store's domain and the
 * web host are pretend ones in this file; nothing leaves the machine.
 */
import './acceptance/server-only.cjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { visitor } = require('./acceptance/next-headers.cjs') as { visitor: { jar: Map<string, string>; headers: Headers } };
import { randomBytes } from 'node:crypto';

if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) {
  console.error('Refusing to run: DATABASE_URL must point at a local database.');
  process.exit(1);
}
process.env.SMTP_HOST = '';
process.env.APP_URL = process.env.CHECKOUT_URL = 'https://app.ours.dev';
for (const k of ['DOMAINS_VERCEL_TOKEN', 'DOMAINS_VERCEL_PROJECT', 'VERCEL_PROJECT_ID', 'DOMAINS_VERCEL_TEAM']) process.env[k] = '';

let passed = 0;
let failed = 0;
function check(id: string, name: string, ok: boolean, detail: unknown = '') {
  if (ok) passed++;
  else failed++;
  console.log(ok ? `  ok    ${id}  ${name}` : `  FAIL  ${id}  ${name}  ${JSON.stringify(detail)}`);
}

// ---------------------------------------------------------------- a pretend web host
const hosted = new Map<string, boolean>();
const calls: { method: string; url: string; auth: string }[] = [];
let hostMode: 'ok' | 'conflict' | 'extra' | 'down' = 'ok';
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.host !== 'api.vercel.com') throw new Error(`The suite must not reach ${url.host}`);
  const method = init?.method ?? 'GET';
  calls.push({ method, url: url.pathname + url.search, auth: new Headers(init?.headers).get('authorization') ?? '' });
  if (hostMode === 'down') throw new Error('offline');
  const name = decodeURIComponent(url.pathname.split('/domains/')[1]?.replace(/\/verify$/, '') ?? '');
  const answer = (host: string) => Response.json({ name: host, verified: hosted.get(host), verification: hosted.get(host) ? undefined : [{ type: 'TXT', domain: '_vercel.shop.dev', value: 'vc-1' }] });
  if (method === 'DELETE') return hosted.delete(name) ? Response.json({}) : Response.json({}, { status: 404 });
  if (method === 'GET') return hosted.has(name) ? answer(name) : Response.json({}, { status: 404 });
  if (url.pathname.endsWith('/verify')) return hosted.get(name) ? answer(name) : Response.json({ error: { code: 'x' } }, { status: 400 });
  if (hostMode === 'conflict') return Response.json({ error: { code: 'domain_already_in_use' } }, { status: 409 });
  const host = JSON.parse(String(init?.body)).name;
  hosted.set(host, hostMode !== 'extra');
  return answer(host);
}) as typeof fetch;

async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'shown';
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? '';
    if (/NOT_FOUND|;404/.test(digest)) return 'not found';
    if (digest.startsWith('NEXT_REDIRECT')) return digest.split(';')[2];
    throw error;
  }
}

async function main() {
  const { prisma } = await import('../src/lib/db');
  const { parseHostname, productPath, bareHost } = await import('../src/lib/domains/hostname');
  const { net, addDomain, checkDomain, checkAllDomains, removeDomain, proofFor, proofName, domainsToAddByHand } = await import('../src/lib/domains/service');
  const { belongsHere, onlyThisStore, originHere, storeOnThisHost, storeOrigin, productLinks } = await import('../src/lib/domains/origin');
  const { POST: domainCheck } = await import('../src/app/api/domain-check/route');
  const { provisionAccountDefaults } = await import('../src/lib/gateway/context');
  const { default: Home } = await import('../src/app/page');

  const RUN = randomBytes(4).toString('hex');
  const HOST = `pay.shop-${RUN}.dev`;
  const store = async (name: string, planTier: 'AGENCY' | 'PROFESSIONAL') => {
    const a = await prisma.account.create({ data: { name, slug: `${name}-${RUN}`, planTier } });
    await provisionAccountDefaults(a.id, name);
    return a;
  };
  const a = await store('amber', 'AGENCY');
  const b = await store('birch', 'AGENCY');

  // Pretend DNS, and a domain that reaches the real answering route while it is "up".
  const txt = new Map<string, string[]>();
  const up = new Set<string>();
  let online = true;
  net.txt = async (name) => txt.get(name) ?? [];
  net.wait = async () => {};
  net.post = async (url, body) => {
    const host = new URL(url).host;
    if (!online || (host !== 'app.ours.dev' && !up.has(host))) throw new Error('unreachable');
    const res = await domainCheck(new Request(url, { method: 'POST', body, headers: { host } }));
    return { status: res.status, body: await res.text() };
  };
  const on = (host: string) => visitor.headers.set('host', host);
  const row = (accountId: string) => prisma.domain.findFirst({ where: { accountId } });
  const look = async (accountId: string) => checkDomain((await row(accountId))!);
  const live = async (accountId: string) => Boolean((await row(accountId))?.verifiedAt);

  try {
    console.log('\nWhich names');
    const ok = (s: string) => parseHostname(s, ['app.ours.dev']).host;
    check('N1', 'a pasted address is read as its name', ok(' https://Pay.Shop.dev/x?y=1 ') === 'pay.shop.dev' && ok('pay.shop.dev.') === 'pay.shop.dev' && ok('pay.bücher.de') === 'pay.xn--bcher-kva.de');
    const bad = ['', 'shop.dev', 'www.shop.dev', 'localhost', '127.0.0.1', '[::1]', 'pay.shop.local', 'x.methodepay.com', 'app.ours.dev', 'x.app.ours.dev', 'x.vercel.app', 'pay..shop.dev', 'pay.shop.dev:80', '-a.shop.dev', 'a b.shop.dev', 'user@pay.shop.dev', '10.0.0.0x1', 'pay.shop.1'];
    check('N2', 'ours, private, shared and malformed names are refused', bad.every((s) => ok(s) === undefined), bad.filter((s) => ok(s)));
    check('N3', 'short product addresses never hide a page of the app', productPath(true, 's', 'guide') === '/guide' && productPath(true, 's', 'login') === '/c/s/login' && productPath(false, 's', 'guide') === '/c/s/guide' && bareHost('Pay.Shop.dev:443') === 'pay.shop.dev');
    const { readdirSync } = await import('node:fs');
    const top = readdirSync('src/app', { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[([]/.test(d.name)).map((d) => d.name);
    const auth = readdirSync('src/app/(auth)', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const files = readdirSync('public', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const open = [...top, ...auth, ...files].filter((n) => productPath(true, 's', n) === `/${n}`);
    check('N4', 'and that list covers every page there is', open.length === 0, open);

    console.log('\nProving it');
    check('P1', 'added, but nothing uses it yet', (await addDomain(a.id, HOST, 't')).error === undefined && !(await storeOrigin(a.id)).own);
    up.add(HOST);
    check('P2', 'reaching us is not enough without the TXT record', (await look(a.id)).state === 'proof' && !(await live(a.id)));
    txt.set(proofName(HOST), ['v=spf1', 'methodepay-wrong']);
    check('P3', 'a wrong record is refused', (await look(a.id)).state === 'proof');
    txt.set(proofName(HOST), [proofFor(a.id, HOST)]);
    up.delete(HOST);
    const waiting = await look(a.id);
    check('P4', 'the record alone is not enough either', waiting.state === 'waiting' && !(await live(a.id)), waiting);
    check('P5', 'the platform owner sees what to add by hand', (await domainsToAddByHand()).some((d) => d.hostname === HOST));
    up.add(HOST);
    check('P6', 'both: it is live', (await look(a.id)).state === 'live' && (await live(a.id)));
    const origin = await storeOrigin(a.id);
    check('P7', 'links use it, with short product addresses', origin.origin === `https://${HOST}` && (await productLinks(a))('guide') === `https://${HOST}/guide`, origin);
    check('P8', 'one address for each store', /Remove/.test((await addDomain(a.id, `x.shop-${RUN}.dev`, 't')).error ?? ''));

    console.log('\nTwo stores, one name');
    const grab = await addDomain(b.id, HOST, 't');
    check('T1', 'another store cannot take it by typing it', Boolean(grab.error) && (await live(a.id)) && !(await row(b.id)));
    check('T2', 'it is told how to prove it, with its own code', 'record' in grab && grab.record?.value === proofFor(b.id, HOST) && grab.record.value !== proofFor(a.id, HOST), grab);

    console.log('\nWhat opens on it');
    on(HOST);
    check('H1', 'the store is recognised', (await storeOnThisHost())?.accountId === a.id && (await originHere(a.id)) === `https://${HOST}`);
    check('H2', 'its own pages open, another store’s do not', (await belongsHere(a.id)) && (await outcome(() => onlyThisStore(a.id))) === 'shown' && (await outcome(() => onlyThisStore(b.id))) === 'not found');
    check('H3', 'the bare address shows buyers their orders, not our sign-in', (await outcome(() => Home())) === `/my/${a.slug}`);
    on('app.ours.dev');
    check('H4', 'on our address every store opens, and buyers stay there', (await belongsHere(a.id)) && (await belongsHere(b.id)) && (await originHere(a.id)) === 'https://app.ours.dev');
    on('evil.example');
    check('H5', 'an unknown name never ends up in a link', (await originHere(a.id)) === 'https://app.ours.dev');

    console.log('\nWhen it breaks');
    online = false;
    check('B1', 'our own outage changes nothing', (await look(a.id)).state === 'unsure' && (await live(a.id)));
    online = true;
    up.delete(HOST);
    txt.delete(proofName(HOST));
    await checkAllDomains();
    check('B2', 'the store’s outage puts links back on our address', !(await live(a.id)) && (await storeOrigin(a.id)).origin === 'https://app.ours.dev');
    check('B3', 'and is written down once', (await checkAllDomains()) && (await prisma.auditLog.count({ where: { accountId: a.id, action: 'domain.down' } })) === 1);
    up.add(HOST);
    txt.set(proofName(HOST), [proofFor(a.id, HOST)]);
    await checkAllDomains();
    check('B4', 'it comes back by itself', await live(a.id));
    await prisma.account.update({ where: { id: a.id }, data: { planTier: 'PROFESSIONAL' } });
    on(HOST);
    check('B5', 'a smaller plan: new links on our address, shared ones still open', !(await storeOrigin(a.id)).own && (await belongsHere(a.id)) && (await live(a.id)));
    await prisma.account.update({ where: { id: a.id }, data: { planTier: 'AGENCY' } });

    console.log('\nThe domain changes hands');
    txt.set(proofName(HOST), [proofFor(b.id, HOST)]);
    check('C1', 'whoever controls the DNS gets it', (await addDomain(b.id, HOST, 't')).error === undefined && !(await row(a.id)) && (await look(b.id)).state === 'live');
    check('C2', 'the first store has it in its history', (await prisma.auditLog.count({ where: { accountId: a.id, action: 'domain.lost' } })) === 1);

    console.log('\nThe web host');
    await removeDomain(b.id, 't');
    check('W1', 'nothing is sent to it without a token', calls.length === 0, calls);
    process.env.DOMAINS_VERCEL_TOKEN = 'tok';
    process.env.DOMAINS_VERCEL_PROJECT = 'prj';
    process.env.DOMAINS_VERCEL_TEAM = 'team';
    await addDomain(b.id, HOST, 't');
    txt.delete(proofName(HOST));
    await look(b.id);
    check('W2', 'an unproven name is never sent', calls.length === 0, calls);
    txt.set(proofName(HOST), [proofFor(b.id, HOST)]);
    hostMode = 'conflict';
    const conflict = await look(b.id);
    hostMode = 'down';
    const down = await look(b.id);
    check('W3', 'a refusal or an outage is explained, and nothing goes live', conflict.state === 'hosting' && down.state === 'hosting' && !(await live(b.id)), { conflict, down });
    hostMode = 'extra';
    const extra = await look(b.id);
    check('W4', 'an extra record it asks for is passed on', extra.state === 'records' && extra.records[0].value === 'vc-1', extra);
    hosted.clear();
    hostMode = 'ok';
    check('W5', 'added to our project and team, then live', (await look(b.id)).state === 'live' && hosted.get(HOST) === true && calls.some((c) => c.method === 'POST' && c.url === '/v10/projects/prj/domains?teamId=team' && c.auth === 'Bearer tok'), calls.at(-1));
    await removeDomain(b.id, 't');
    check('W6', 'removed there too', !hosted.has(HOST) && !(await row(b.id)));
  } finally {
    await prisma.account.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
}

main()
  .catch((e) => {
    console.error(e);
    failed++;
  })
  .finally(() => process.exit(failed ? 1 : 0));
