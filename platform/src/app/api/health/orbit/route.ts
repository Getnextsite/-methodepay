import { NextResponse } from 'next/server';
import { orbitHealth } from '@/lib/orbit/health';

export const dynamic = 'force-dynamic';

/**
 * For an outside uptime monitor: 200 while crypto payment watching works, 503
 * when the worker stopped or reads keep failing. Shows no store data.
 */
export async function GET() {
  const h = await orbitHealth().catch(() => null);
  if (!h) return NextResponse.json({ ok: false, error: 'database' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const minutes = h.workerSeen ? Math.round((Date.now() - h.workerSeen.getTime()) / 60_000) : null;
  return NextResponse.json(
    { ok: h.ok, worker: h.worker, worker_last_seen_minutes: minutes, failing_reads: h.failingReads },
    { status: h.ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
