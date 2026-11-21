import 'server-only';
import { createVerify } from 'node:crypto';
import { env } from '../../env';

/**
 * Signature checking for on-ramp callbacks.
 *
 * The upstream signs every callback: RSA-2048, SHA-256, PKCS#1 v1.5, base64 in
 * `X-PayGate-Signature`, with the key id in `X-PayGate-Key-Id`. What is signed
 * is the complete URL it requested — our registered callback, with every query
 * parameter in the order sent and the encoding sent.
 *
 * Two details decide whether this works at all.
 *
 * The scheme, host and path come from our own configuration rather than from
 * the incoming request. A Host header is attacker-controlled and we sit behind
 * a proxy that rewrites it, so trusting it would both break verification and
 * hand an attacker the ability to choose what gets verified.
 *
 * The query string is taken as raw bytes and never rebuilt from parsed
 * parameters. Re-encoding changes a byte somewhere — a space, a slash, the
 * order of keys — and the signature fails on a payment that was perfectly
 * genuine.
 *
 * The published samples all assume a registered callback with no query string
 * of its own. Ours carries `?order=…&token=…`, and the upstream echoes those
 * back ahead of its own parameters, so the signed string is the full incoming
 * URL rather than the sample's "registered URL + ? + query". That difference
 * is untested against a live callback, which is why `verifyPaygateSignature`
 * reports rather than decides — see the caller.
 */

/**
 * Pinned rather than fetched: the upstream says to ship it, and a key fetched
 * per callback is a network dependency inside a payment confirmation.
 * Verified byte-for-byte against the published PEM on 2026-11-21.
 */
const PUBLIC_KEYS: Record<string, string> = {
  v1: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsSTZxO5ze2B2QdkfYUuI
1KgBKcwuKfYq35ktaJFH0m3EfUQhn+6qgTsYHedF/49uFm6UP20tm3/mhwVfcTIa
vdfZhBtcQhyRAa4RDvHlrobZ0y/no99uPqOMLwOCgSRE6LPOpz2hOBM0/p1MX9UV
NiR7XuWDP+JPWEaI0agBK0hEzaEC1foyHv+QgjrM4Mt/1oXl0PDFbP5hVIg6rc7j
q8c4+cyC/iEPWraWnFipBDHA01svSkUoAB8WxlFDwaJ2dh5k1hRlYH2fbZOaGqIh
g1Vxb9qrSEEAZh/PxAtK7NkksvxyPa5eRQpCAyO7LJ2xKOuZ8iFJnI4+iJ76IHRR
TwIDAQAB
-----END PUBLIC KEY-----`,
};

export type SignatureCheck =
  /** Header present and the signature matched one candidate string. */
  | { state: 'valid'; keyId: string }
  /** No signature header. Older integrations and manual replays look like this. */
  | { state: 'absent' }
  /** Signed with a key id we do not hold; we cannot judge it either way. */
  | { state: 'unknown-key'; keyId: string }
  /** Header present and nothing matched. Either tampering or our string is wrong. */
  | { state: 'mismatch'; keyId: string };

/** The raw query exactly as it arrived, without parsing or re-encoding it. */
function rawQuery(requestUrl: string): string {
  const q = requestUrl.indexOf('?');
  return q === -1 ? '' : requestUrl.slice(q + 1);
}

export function verifyPaygateSignature(request: Request, callbackPath: string): SignatureCheck {
  const presented = request.headers.get('x-paygate-signature');
  if (!presented) return { state: 'absent' };

  const keyId = request.headers.get('x-paygate-key-id') ?? 'v1';
  const pem = PUBLIC_KEYS[keyId];
  if (!pem) return { state: 'unknown-key', keyId };

  const query = rawQuery(request.url);
  const base = `${env.appUrl}${callbackPath}`;

  // The documented construction, and the one the published samples produce.
  // They differ only when the registered callback already has a query of its
  // own, which ours does, so both are tried rather than betting on a reading
  // of prose that cannot be checked without a live payment.
  const candidates = query ? [`${base}?${query}`, base] : [base];

  for (const candidate of candidates) {
    try {
      const verifier = createVerify('RSA-SHA256');
      verifier.update(candidate, 'utf8');
      verifier.end();
      if (verifier.verify(pem, presented, 'base64')) return { state: 'valid', keyId };
    } catch {
      // A malformed base64 signature is a mismatch, not a crash.
    }
  }

  return { state: 'mismatch', keyId };
}
