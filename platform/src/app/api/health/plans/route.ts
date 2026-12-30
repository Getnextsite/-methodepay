import { NextResponse } from 'next/server';
import { plansOnSale } from '@/lib/plan-store';

export const dynamic = 'force-dynamic';

/** Whether a store owner can buy a plan right now. Shows no store data. */
export async function GET() {
  const ok = await plansOnSale().catch(() => false);
  return NextResponse.json({ ok }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
