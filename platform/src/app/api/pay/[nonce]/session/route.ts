import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { openSession } from '@/lib/orbit/engine';

export const dynamic = 'force-dynamic';

/** Lock a rate, address and unique amount for the coin the buyer picked. Needs the secret link. */
export async function POST(request: Request, props: { params: Promise<{ nonce: string }> }) {
  const params = await props.params;
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(params.nonce)) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { walletId?: unknown } | null;
  if (typeof body?.walletId !== 'string' || body.walletId.length > 64) return NextResponse.json({ error: 'Pick a coin first.' }, { status: 400 });
  const quote = await openSession(params.nonce, body.walletId);
  // The quote can hold an address the page was not drawn with, so it brings its own QR.
  const qr = quote.state === 'open' ? await QRCode.toDataURL(quote.address, { margin: 1, width: 200 }).catch(() => null) : null;
  return NextResponse.json({ ...quote, qr }, { headers: { 'Cache-Control': 'no-store' } });
}
