import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/crypto';
import { heartbeat, tick } from '@/lib/orbit/engine';
import { checkOrbit } from '@/lib/orbit/health';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** One round of payment watching. Called by scripts/orbit-worker.mjs, as often as the last answer asked. */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET is not set, so this endpoint is disabled.' }, { status: 503 });
  const header = request.headers.get('authorization') ?? '';
  const presented = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!presented || !safeEqual(presented, secret)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const result = await tick();
  await heartbeat();
  // The worker is back, or reads fail: say so.
  await checkOrbit().catch(() => null);
  return NextResponse.json(result);
}
