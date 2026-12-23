import type { AdSettings } from './settings';

/**
 * The page the ad networks' own scripts run in.
 *
 * It is a sandboxed frame with no origin of its own. The scripts cannot read
 * the checkout around them: not the order's private address, not what the
 * buyer types, not a signed-in session. They get one event, by message, and a
 * cookie jar that holds only what they wrote themselves (public/ads-frame.js).
 */
export function frameHeaders(nonce: string): Record<string, string> {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': `sandbox allow-scripts; default-src 'none'; script-src 'nonce-${nonce}' 'strict-dynamic'; img-src https:; connect-src https:; frame-src https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`,
  };
}

export function framePage(settings: AdSettings, nonce: string): string {
  const { metaId, tiktokId, gaId, googleAds } = settings;
  const ids = JSON.stringify({ metaId, tiktokId, gaId, googleAds }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Checkout</title></head><body><script nonce="${nonce}">window.adIds=${ids}</script><script nonce="${nonce}" src="/ads-frame.js"></script></body></html>`;
}
