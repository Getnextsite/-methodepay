import { NextResponse } from 'next/server';
import { ConfirmationError, uploadReceipt } from '@/lib/confirmation/service';
import { FILE_LIMITS } from '@/lib/confirmation/files';

export const dynamic = 'force-dynamic';

/**
 * A buyer attaching a screenshot or receipt, keyed on the order's secret link.
 * One file per request. The file is checked by its own bytes and stored
 * privately; it joins the evidence when the form is sent.
 */
export async function POST(request: Request, props: { params: Promise<{ nonce: string }> }) {
  const params = await props.params;
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(params.nonce)) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > FILE_LIMITS.maxBytes + 64 * 1024) {
    return NextResponse.json({ error: 'That file is over 4 MB. Send a screenshot or a smaller PDF.' }, { status: 413 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'Choose a file to attach.' }, { status: 400 });
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const saved = await uploadReceipt(params.nonce, { bytes, name: file.name || 'receipt' });
    return NextResponse.json({ ok: true, file: saved });
  } catch (error) {
    if (error instanceof ConfirmationError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[receipt upload]', error);
    return NextResponse.json({ error: 'Could not store that file. Please try again.' }, { status: 502 });
  }
}
