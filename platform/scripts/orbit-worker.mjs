/**
 * Background worker: asks the app to look for crypto payments: every 20 seconds
 * while one is expected, every half hour otherwise (the app's answer says which).
 * Every half hour it also asks for the housekeeping: webhook and message
 * retries, abandoned checkouts, provider checks. The daily Vercel cron remains
 * as a fallback.
 * All the work and all the locking are in the app, so this can be restarted,
 * or run twice, at any time.
 *
 *   ORBIT_URL    the app, e.g. http://app:3000
 *   CRON_SECRET  same value as the app
 */
const app = process.env.ORBIT_URL ?? 'http://app:3000';
const SWEEP_MS = 30 * 60_000;
const SWEEP_RETRY_MS = 5 * 60_000;
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error('CRON_SECRET is not set');
  process.exit(1);
}

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { stopping = true; });

async function ask(path, timeoutMs) {
  const res = await fetch(`${app}${path}`, { method: 'POST', headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(timeoutMs) });
  return { ok: res.ok, status: res.status, body: await res.text() };
}

// On its own beside the loop, so a slow round of housekeeping never delays finding a payment.
let sweeping = false;
let sweepAt = 0;
async function sweep() {
  if (sweeping || Date.now() < sweepAt) return;
  sweeping = true;
  let ok = false;
  try {
    const res = await ask('/api/cron/sweep', 280_000);
    ok = res.ok;
    // The status only: the answer is long and is not needed here.
    console.log(new Date().toISOString(), `housekeeping ${res.status}`);
  } catch (e) {
    console.log(new Date().toISOString(), `housekeeping failed: ${e instanceof Error ? e.message : e}`);
  }
  // A little under the half hour, so the next idle round is not just too early.
  sweepAt = Date.now() + (ok ? SWEEP_MS - 60_000 : SWEEP_RETRY_MS);
  sweeping = false;
}

let lastLine = '';
while (!stopping) {
  const started = Date.now();
  let line;
  let wait = 20_000;
  try {
    const res = await ask('/api/cron/orbit', 75_000);
    line = `${res.status} ${res.body.slice(0, 200)}`;
    if (res.ok) {
      wait = Math.min(3_600_000, Math.max(5_000, Number(JSON.parse(res.body).nextMs) || wait));
      void sweep();
    }
  } catch (e) {
    line = `failed: ${e instanceof Error ? e.message : e}`;
  }
  // Log changes, not every round.
  if (line !== lastLine) console.log(new Date().toISOString(), line);
  lastLine = line;
  const until = started + wait;
  while (!stopping && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
}
