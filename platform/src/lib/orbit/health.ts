import 'server-only';
import { prisma } from '../db';
import { env } from '../env';
import { loadMerchantContext } from '../gateway/context';
import { escapeHtml, notifyMerchantAlert, sendEmail } from '../notifier';
import { transmitTelegram } from '../notifications/transport';

/**
 * Is payment watching working? The worker cannot report its own death, so
 * this is asked from elsewhere too: buyers' payment pages, the housekeeping
 * cron, and /api/health/orbit for an outside uptime monitor.
 *
 * Who is told, once when it starts and once when it is over:
 *   OPS_ALERT_EMAILS                          the platform's operators (comma separated)
 *   OPS_TELEGRAM_BOT_TOKEN, OPS_TELEGRAM_CHAT_ID   the same, by Telegram
 *   stores that find payments by themselves and had a quote in the last day, when the worker stopped
 */

/** The worker reports in at least every half hour; this allows for one slow round. */
export const WORKER_LATE_MS = 40 * 60_000;
/** An address whose reads have all failed for this long is a problem, not a hiccup. */
export const READS_FAILING_MS = 60 * 60_000;
const CHECK_EVERY_MS = 5 * 60_000;
const DAY = 86_400_000;

export type WorkerState = 'ok' | 'late' | 'never';

/** Pure: a worker that never reported is not installed, which is not an outage. */
export function workerState(lastOkAt: Date | null | undefined, now = Date.now()): WorkerState {
  if (!lastOkAt) return 'never';
  return now - lastOkAt.getTime() > WORKER_LATE_MS ? 'late' : 'ok';
}

export type OrbitHealth = { ok: boolean; worker: WorkerState; workerSeen: Date | null; failingReads: number };

export async function orbitHealth(now = Date.now()): Promise<OrbitHealth> {
  const hourAgo = new Date(now - READS_FAILING_MS);
  const [worker, failingReads] = await Promise.all([
    prisma.cryptoScanState.findUnique({ where: { id: 'worker' } }),
    prisma.cryptoScanState.count({
      where: {
        NOT: [{ id: 'worker' }, { id: { startsWith: 'alert:' } }],
        lastError: { not: null },
        lastRunAt: { gt: hourAgo },
        // Read well before, and not once since. (One never read at all is a bad address, not an outage.)
        lastOkAt: { lt: hourAgo },
      },
    }),
  ]);
  const state = workerState(worker?.lastOkAt, now);
  return { ok: state !== 'late' && failingReads === 0, worker: state, workerSeen: worker?.lastOkAt ?? null, failingReads };
}

type Change = { opened: string[]; closed: string[] };

/**
 * Look, and tell people when something started or stopped being wrong. Cheap
 * to call often: it looks at most every five minutes unless forced.
 */
export async function checkOrbit(opts: { force?: boolean } = {}): Promise<Change> {
  const done: Change = { opened: [], closed: [] };
  const now = Date.now();
  await prisma.cryptoScanState.createMany({ data: [{ id: 'alert:check' }], skipDuplicates: true });
  const mine = await prisma.cryptoScanState.updateMany({
    where: { id: 'alert:check', ...(opts.force ? {} : { OR: [{ lastRunAt: null }, { lastRunAt: { lt: new Date(now - CHECK_EVERY_MS) } }] }) },
    data: { lastRunAt: new Date(now) },
  });
  if (!mine.count) return done;

  const h = await orbitHealth(now);
  const minutes = h.workerSeen ? Math.round((now - h.workerSeen.getTime()) / 60_000) : 0;
  await episode('alert:worker', h.worker === 'late', done, {
    subject: 'MethodePay: crypto payment watching has stopped',
    lines: [
      `The background worker last reported ${minutes} minutes ago.`,
      'Payments are still found while a buyer keeps the payment page open, and buyers can paste their transaction ID. Payments sent after the buyer left the page wait until the worker runs again; none are lost.',
      'Fix: see docs/orbit-runbook.md, "The worker stopped".',
    ],
    merchants: {
      subject: 'Crypto payments are being found more slowly',
      lines: [
        'MethodePay is not looking for crypto payments in the background right now. Payments are still found while the buyer keeps the payment page open, and buyers can paste their transaction ID.',
        'Payments that arrive meanwhile are found as soon as it runs again. You do not need to do anything.',
      ],
    },
  }, {
    subject: 'MethodePay: crypto payment watching is running again',
    lines: ['The background worker reports in again. Payments that arrived meanwhile are being matched now.'],
    merchants: { subject: 'Crypto payments are found normally again', lines: ['MethodePay is looking for crypto payments in the background again.'] },
  });
  await episode('alert:reads', h.failingReads > 0, done, {
    subject: 'MethodePay: blockchain reads are failing',
    lines: [
      `Reading ${h.failingReads} watched ${h.failingReads === 1 ? 'address has' : 'addresses have'} failed for over an hour, on every source.`,
      'Fix: see docs/orbit-runbook.md, "Reads keep failing".',
    ],
  }, {
    subject: 'MethodePay: blockchain reads work again',
    lines: ['Every watched address was read successfully again.'],
  });
  return done;
}

type Message = { subject: string; lines: string[]; merchants?: { subject: string; lines: string[] } };

/** One alert when it starts, one when it ends, whoever calls first. */
async function episode(id: string, bad: boolean, done: Change, start: Message, end: Message): Promise<void> {
  await prisma.cryptoScanState.createMany({ data: [{ id }], skipDuplicates: true });
  // `busyUntil` holds when the current episode started; null while all is well.
  const flipped = await prisma.cryptoScanState.updateMany({
    where: bad ? { id, busyUntil: null } : { id, busyUntil: { not: null } },
    data: { busyUntil: bad ? new Date() : null, lastError: bad ? start.subject : null },
  });
  if (!flipped.count) return;
  (bad ? done.opened : done.closed).push(id.slice('alert:'.length));
  await tell(bad ? start : end).catch((e) => console.error('[orbit] health alert failed', e instanceof Error ? e.message : e));
}

async function tell(m: Message): Promise<void> {
  const html = `<h2 style="font-family:system-ui,sans-serif">${escapeHtml(m.subject)}</h2>${m.lines.map((l) => `<p style="font-family:system-ui,sans-serif">${escapeHtml(l)}</p>`).join('')}`;
  const ops = (process.env.OPS_ALERT_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  await Promise.all(ops.map((to) => sendEmail({ to, subject: m.subject, html })));
  const [token, chat] = [process.env.OPS_TELEGRAM_BOT_TOKEN, process.env.OPS_TELEGRAM_CHAT_ID];
  if (token && chat) await transmitTelegram(token, chat, { text: [`<b>${escapeHtml(m.subject)}</b>`, ...m.lines.map(escapeHtml)].join('\n') });
  if (!m.merchants) return;
  const stores = await prisma.notificationSettings.findMany({
    where: { chainVerify: { path: ['watch'], equals: true }, account: { cryptoSessions: { some: { createdAt: { gt: new Date(Date.now() - DAY) } } } } },
    select: { accountId: true },
    take: 500,
  });
  for (const { accountId } of stores) {
    await notifyMerchantAlert(await loadMerchantContext(accountId), m.merchants.subject, m.merchants.lines, {
      href: `${env.appUrl}/dashboard/crypto`,
      label: 'See your crypto payments',
    }).catch(() => false);
  }
}
