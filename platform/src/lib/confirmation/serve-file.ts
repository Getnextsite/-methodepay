import 'server-only';
import { openReceipt } from './service';

/**
 * Hand a stored receipt to someone already allowed to see it. The headers
 * keep the browser from treating it as anything but the image or PDF it is.
 */
export async function receiptResponse(fileId: string, accountId: string, download: boolean): Promise<Response> {
  if (!/^[a-z0-9]{20,40}$/.test(fileId)) return new Response('Not found', { status: 404 });
  const found = await openReceipt(fileId, accountId);
  if (!found) return new Response('Not found', { status: 404 });
  const name = found.file.name.replace(/[^\w .-]/g, '_');
  return new Response(found.body, {
    headers: {
      'Content-Type': found.file.contentType,
      'Content-Length': String(found.file.size),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${name}"`,
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
