/**
 * Acceptance suite for password reset.
 *
 *   npm run acceptance:reset
 *
 * Uses the real actions and a local database. Mail goes to a pretend server in
 * this file and no further.
 */
import './acceptance/server-only.cjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { visitor } = require('./acceptance/next-headers.cjs') as { visitor: { jar: Map<string, string>; headers: Headers } };
import net from 'node:net';
import { randomBytes } from 'node:crypto';

if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL ?? 'postgres://x').hostname)) {
  console.error('Refusing to run: DATABASE_URL must point at a local database.');
  process.exit(1);
}

let passed = 0;
let failed = 0;
function check(id: string, name: string, ok: boolean, detail: unknown = '') {
  if (ok) passed++;
  else failed++;
  console.log(ok ? `  ok    ${id}  ${name}` : `  FAIL  ${id}  ${name}  ${JSON.stringify(detail)}`);
}

// ---------------------------------------------------------------- a pretend mail server
const mail: { to: string; text: string }[] = [];
const server = net.createServer((s) => {
  let to = '';
  let data: string | null = null;
  let rest = '';
  s.write('220 test\r\n');
  s.on('error', () => {});
  s.on('data', (chunk) => {
    rest += chunk.toString();
    for (let i = rest.indexOf('\r\n'); i >= 0; i = rest.indexOf('\r\n')) {
      const line = rest.slice(0, i);
      rest = rest.slice(i + 2);
      if (data !== null) {
        if (line === '.') {
          mail.push({ to, text: data.replace(/=\n/g, '').replace(/=3D/g, '=') });
          data = null;
          s.write('250 ok\r\n');
        } else data += `${line}\n`;
      } else if (/^RCPT/i.test(line)) {
        to = /<([^>]+)>/.exec(line)?.[1] ?? '';
        s.write('250 ok\r\n');
      } else if (/^DATA/i.test(line)) {
        data = '';
        s.write('354 go\r\n');
      } else if (/^QUIT/i.test(line)) s.end('221 bye\r\n');
      else s.write('250 ok\r\n');
    }
  });
});

// Work the app does after its reply. Run here when the suite says so.
let later: (() => unknown)[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require('node:module');
const load = Module._load;
Module._load = function (request: string, ...more: unknown[]) {
  const real = load.call(this, request, ...more);
  return request === 'next/server' ? { ...real, after: (fn: () => unknown) => void later.push(fn) } : real;
};
const settle = async () => {
  const todo = later;
  later = [];
  for (const fn of todo) await fn();
};

type State = { to?: string; error?: string; message?: string };
async function act(run: () => Promise<unknown>): Promise<State> {
  try {
    return ((await run()) ?? {}) as State;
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
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.SMTP_HOST = '';
  process.env.SMTP_PORT = String((server.address() as net.AddressInfo).port);
  process.env.SMTP_USER = '';
  process.env.SMTP_SECURE = 'false';
  process.env.APP_URL = 'https://app.test';

  const { prisma } = await import('../src/lib/db');
  const { hashPassword } = await import('../src/lib/auth');
  const { readResetToken, resetToken, applyPasswordReset } = await import('../src/lib/password-reset');
  const { forgotPasswordAction, resetPasswordAction } = await import('../src/app/(auth)/reset-actions');
  const { signInAction } = await import('../src/app/(auth)/actions');

  const RUN = randomBytes(4).toString('hex');
  const at = (ip: string) => visitor.headers.set('x-forwarded-for', ip);
  const newUser = async (name: string, more: object = {}) =>
    prisma.user.create({ data: { email: `${name}-${RUN}@example.com`, passwordHash: await hashPassword('old password 1'), ...more } });
  const ask = (email: string) => act(() => forgotPasswordAction(undefined, form({ email })));
  const reset = (token: string, password = 'new password 1', confirm = password) => act(() => resetPasswordAction(undefined, form({ token, password, confirm })));
  const signIn = (email: string, password: string) => act(() => signInAction(undefined, form({ email, password })));
  const linkIn = (text: string) => /https:\/\/app\.test\/reset\/([\w.-]+)/.exec(text)?.[1] ?? '';
  const user = await newUser('amina');
  const other = await newUser('sam');
  const safe = await newUser('two', { totpEnabledAt: new Date() });

  try {
    console.log('\nAsking for a link');
    at(`10.1.${parseInt(RUN.slice(0, 2), 16)}.1`);
    const off = await ask(user.email);
    check('R1', 'with no email set up it says so, and promises nothing', /cannot send/.test(off.error ?? '') && later.length === 0, off);
    process.env.SMTP_HOST = '127.0.0.1';
    const known = await ask(` ${user.email.toUpperCase()} `);
    await settle();
    const unknown = await ask(`nobody-${RUN}@example.com`);
    await settle();
    check('R2', 'known and unknown emails get the same reply', Boolean(known.message) && known.message!.replace(user.email, 'X') === unknown.message?.replace(`nobody-${RUN}@example.com`, 'X'), { known, unknown });
    check('R3', 'only the known one gets a mail, with a link to this app', mail.length === 1 && mail[0].to === user.email && Boolean(linkIn(mail[0].text)), mail);
    const token = linkIn(mail[0].text);
    check('R4', 'the mail names nobody and shows no password', !/old password|\$2[aby]\$/.test(mail[0].text));
    check('R5', 'a bad address is refused', Boolean((await ask('not an email')).error));

    console.log('\nThe link');
    const [body, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ u: other.id, x: Date.now() + 60_000 })).toString('base64url');
    const longer = Buffer.from(JSON.stringify({ u: user.id, x: Date.now() + 9e9 })).toString('base64url');
    const bad = [`${forged}.${sig}`, `${longer}.${sig}`, body, `${body}.`, `${body}.x`, `${token}.x`, '', 'bnVsbA.x', `${body}.${sig.slice(0, -1)}`];
    check('L1', 'changed in any way, it opens nothing', (await Promise.all(bad.map(readResetToken))).every((r) => r === null));
    check('L2', 'after 30 minutes it is dead', (await readResetToken(resetToken(user, Date.now() - 31 * 60_000))) === null && (await readResetToken(resetToken(user, Date.now() - 29 * 60_000)))?.id === user.id);
    check('L3', 'opening it does not use it up', (await readResetToken(token))?.id === user.id && (await readResetToken(token))?.id === user.id);
    check('L4', 'a short or mistyped password is refused and keeps the link', /10 characters/.test((await reset(token, 'short')).error ?? '') && /match/.test((await reset(token, 'new password 1', 'new password 2')).error ?? '') && Boolean(await readResetToken(token)));

    console.log('\nThe new password');
    const second = resetToken(user);
    await prisma.session.create({ data: { userId: user.id, tokenHash: `x-${RUN}`, expiresAt: new Date(Date.now() + 86_400_000) } });
    await prisma.session.create({ data: { userId: other.id, tokenHash: `y-${RUN}`, expiresAt: new Date(Date.now() + 86_400_000) } });
    const done = await reset(token);
    await settle();
    check('P1', 'it is saved and signs them in', done.to === '/dashboard' && visitor.jar.has('mp_session'), done);
    const sessions = await prisma.session.findMany({ where: { userId: user.id } });
    check('P2', 'every older session is gone, and nobody else is touched', sessions.length === 1 && sessions[0].tokenHash !== `x-${RUN}` && (await prisma.session.count({ where: { userId: other.id } })) === 1);
    check('P3', 'the link works once, and other links die with it', Boolean((await reset(token)).error) && Boolean((await reset(second)).error));
    check('P4', 'they are told by email', mail.length === 2 && mail[1].to === user.email && /was changed/.test(mail[1].text) && !linkIn(mail[1].text));
    visitor.jar.clear();
    check('P5', 'the old password is refused, the new one works', Boolean((await signIn(user.email, 'old password 1')).error) && (await signIn(user.email, 'new password 1')).to === '/dashboard');
    const race = await Promise.all([applyPasswordReset(other, 'first password'), applyPasswordReset(other, 'second password')]);
    check('P6', 'two uses at the same moment: one wins', race.filter(Boolean).length === 1, race);

    visitor.jar.clear();
    const two = await reset(resetToken(safe));
    check('P7', 'two-factor sign-in is still asked for', two.to === '/login/verify' && !visitor.jar.has('mp_session') && (await prisma.session.count({ where: { userId: safe.id } })) === 0, two);

    console.log('\nLimits');
    const before = mail.length;
    const tries: State[] = [];
    for (let i = 0; i < 6; i++) tries.push(await ask(safe.email));
    later = [];
    check('M1', 'one person cannot fill an inbox', tries.filter((t) => t.message).length === 4 && mail.length === before, tries.map((t) => Boolean(t.message)));
    at(`10.2.${parseInt(RUN.slice(0, 2), 16)}.2`);
    check('M2', 'and that does not lock the owner out from elsewhere', Boolean((await ask(safe.email)).message));
    later = [];
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [user.id, other.id, safe.id] } } });
    await prisma.$disconnect();
    server.close();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
}

main()
  .catch((e) => {
    console.error(e);
    failed++;
  })
  .finally(() => process.exit(failed ? 1 : 0));
