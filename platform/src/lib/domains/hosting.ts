import 'server-only';

/**
 * Telling the web host to answer on a store's domain and get it a certificate.
 *
 * The app runs on Vercel, which only serves domains listed on the project.
 * With DOMAINS_VERCEL_TOKEN set this is done here; without it, the platform
 * owner adds the domain by hand and the next check notices.
 */
const setting = () => ({
  token: process.env.DOMAINS_VERCEL_TOKEN ?? '',
  project: process.env.DOMAINS_VERCEL_PROJECT || process.env.VERCEL_PROJECT_ID || '',
  team: process.env.DOMAINS_VERCEL_TEAM ?? '',
});

export const dnsTarget = () => process.env.CUSTOM_DOMAIN_TARGET || 'cname.vercel-dns.com';
export const hostingAutomatic = () => Boolean(setting().token && setting().project);

export type DnsRecord = { type: string; name: string; value: string };
export type Hosting = { state: 'added' | 'manual' } | { state: 'records'; records: DnsRecord[] } | { state: 'error'; error: string };

type Answer = { status: number; body: { verified?: boolean; verification?: { type?: string; domain?: string; value?: string }[]; error?: { code?: string; message?: string } } };

async function call(method: string, version: string, path: string, body?: object): Promise<Answer> {
  const { token, project, team } = setting();
  const url = new URL(`https://api.vercel.com/${version}/projects/${encodeURIComponent(project)}/domains${path}`);
  if (team) url.searchParams.set('teamId', team);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Answer['body'] };
}

const read = (a: Answer): Hosting =>
  a.body.verified !== false
    ? { state: 'added' }
    : { state: 'records', records: (a.body.verification ?? []).map((v) => ({ type: v.type ?? 'TXT', name: v.domain ?? '', value: v.value ?? '' })).filter((r) => r.name && r.value) };

/** Safe to repeat. */
export async function addToHosting(host: string): Promise<Hosting> {
  if (!hostingAutomatic()) return { state: 'manual' };
  const at = `/${encodeURIComponent(host)}`;
  try {
    let answer = await call('GET', 'v9', at);
    if (answer.status === 404) answer = await call('POST', 'v10', '', { name: host });
    if (answer.status < 300 && answer.body.verified === false) {
      const again = await call('POST', 'v9', `${at}/verify`);
      if (again.status < 300) answer = again;
    }
    if (answer.status < 300) return read(answer);
    console.error('[domains] hosting refused', { host, status: answer.status, code: answer.body.error?.code });
    return {
      state: 'error',
      error: answer.status === 409 ? 'This address is still connected to another website at our host. Remove it there first.' : 'Our host did not accept this address yet. We will keep trying.',
    };
  } catch (error) {
    console.error('[domains] hosting unreachable', { host, error: error instanceof Error ? error.message : String(error) });
    return { state: 'error', error: 'Our host did not answer. We will keep trying.' };
  }
}

export async function removeFromHosting(host: string): Promise<void> {
  if (!hostingAutomatic()) return;
  await call('DELETE', 'v9', `/${encodeURIComponent(host)}`).catch((error) => console.error('[domains] not removed', { host, error: String(error) }));
}
