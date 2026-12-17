/**
 * Receipt files: what we accept and how we name them. Pure, so the checks are
 * tested without storage.
 *
 * The type is decided from the file's own first bytes. The name and the type
 * the browser claims are ignored: both are under the uploader's control.
 */

export const FILE_LIMITS = {
  /** Vercel caps a request body at 4.5 MB; the form shrinks photos to fit. */
  maxBytes: 4 * 1024 * 1024,
  perSubmission: 3,
  /** Every upload ever made for one payment, sent or not. */
  perConfirmation: 15,
} as const;

export type ReceiptType = { mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'; ext: 'jpg' | 'png' | 'webp' | 'pdf' };

export function sniffType(bytes: Uint8Array): ReceiptType | null {
  const at = (i: number, ...sig: number[]) => sig.every((b, j) => bytes[i + j] === b);
  if (bytes.length < 12) return null;
  if (at(0, 0xff, 0xd8, 0xff)) return { mime: 'image/jpeg', ext: 'jpg' };
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: 'image/png', ext: 'png' };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { mime: 'image/webp', ext: 'webp' };
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

/** A display name only: never used in a path, a header unescaped, or HTML unescaped. */
export function safeFileName(name: string, ext: string): string {
  const base = name
    .replace(/\.[^.]*$/, '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N} ._-]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s._-]+/, '')
    .trim()
    .slice(0, 60);
  return `${base || 'receipt'}.${ext}`;
}

export function storageKey(accountId: string, confirmationId: string, fileId: string, ext: string): string {
  return `receipts/${accountId}/${confirmationId}/${fileId}.${ext}`;
}
