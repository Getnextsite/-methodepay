/**
 * Background worker: asks the app to look for crypto payments every 20 seconds.
 * All the work and all the locking are in the app, so this can be restarted,
 * or run twice, at any time.
 *
 *   ORBIT_URL    the app, e.g. http://app:3000
 *   CRON_SECRET  same value as the app
 */
const url = `${process.env.ORBIT_URL ?? 'http://app:3000'}/api/cron/orbit`;
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error('CRON_SECRET is not set');
  process.exit(1);
}

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { stopping = true; });

let lastLine = '';
while (!stopping) {
  const started = Date.now();
  let line;
  try {
    const res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(75_000) });
    line = `${res.status} ${(await res.text()).slice(0, 200)}`;
  } catch (e) {
    line = `failed: ${e instanceof Error ? e.message : e}`;
  }
  // Log changes, not every round.
  if (line !== lastLine) console.log(new Date().toISOString(), line);
  lastLine = line;
  const until = started + 20_000;
  while (!stopping && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
}
