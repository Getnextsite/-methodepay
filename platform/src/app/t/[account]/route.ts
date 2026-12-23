import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { loadAds } from '@/lib/ads/data';
import { frameHeaders, framePage } from '@/lib/ads/frame';

export const dynamic = 'force-dynamic';

/** The sealed page a store's ad scripts run in. See lib/ads/frame. */
export async function GET(_req: Request, props: { params: Promise<{ account: string }> }) {
  const { account: slug } = await props.params;
  const account = await prisma.account.findUnique({ where: { slug }, select: { id: true, suspendedAt: true } });
  const settings = account && !account.suspendedAt ? await loadAds(account.id) : null;
  if (!settings) return new Response('Not found', { status: 404 });
  const nonce = randomBytes(16).toString('base64');
  return new Response(framePage(settings, nonce), { headers: frameHeaders(nonce) });
}
