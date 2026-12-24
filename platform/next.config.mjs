import { fileURLToPath } from 'node:url';

const base = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];
// Signed-in pages cannot be framed by another site, so a click there is a click
// meant for them. Checkout pages can: stores embed them.
const PRIVATE = ['dashboard', 'platform', 'onboarding', 'login', 'signup', 'forgot', 'reset', 'invite', 'my', 'lookup'];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The repository root has its own lockfile (the marketing site); this app is its own root.
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  // Images are shown with plain <img>. The resizer would fetch any address for anyone.
  images: { unoptimized: true },
  experimental: { serverActions: { bodySizeLimit: '2mb' } },
  async headers() {
    return [
      { source: '/:path*', headers: base },
      ...PRIVATE.map((p) => ({ source: `/${p}/:path*`, headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] })),
    ];
  },
};

export default nextConfig;
