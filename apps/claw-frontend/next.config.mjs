import path from 'node:path';

/** @type {import('next').NextConfig} */
// The user-configured hostname (claw.local by default). Wildcard form is only
// added when the value looks like a DNS name (skipped for bare IPs).
const clawHost = process.env.CLAW_HOSTNAME || 'claw.local';
const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(clawHost);
const devOrigins = ['localhost', '127.0.0.1', clawHost];
if (!isIpv4) devOrigins.push(`*.${clawHost}`);

const nextConfig = {
  // Our own barrels (`@/enums`, `@/constants`, `@/utilities`, `@/types`) are
  // imported by nearly every component for one or two names. Without this,
  // importing `ROUTES` evaluates the whole barrel, which is how ~2.7 MB of
  // marketing prose reached the client chunk in the first place. The heavy
  // re-exports are gone now; this keeps the remaining barrels from re-growing
  // the same way.
  experimental: {
    optimizePackageImports: ['@/enums', '@/constants', '@/utilities', '@/types'],
  },
  reactStrictMode: true,
  poweredByHeader: false,
  // `next dev` prints every request URL with its query. The YouTube and TikTok OAuth callbacks carry
  // the provider's one-time code and our state there (nginx keeps them out of its own logs the same
  // way). A standalone production server logs no requests.
  logging: {
    incomingRequests: { ignore: [/^(?:\/[a-z]{2})?\/highlights\/(?:youtube|tiktok)\/callback/i] },
  },
  output: 'standalone',
  // This app is one workspace of a monorepo and imports @claw/shared-types from
  // packages/, which lives above the app directory. Pinning the tracing root to
  // the repo root keeps those files in the standalone bundle and — more
  // importantly — makes the bundle layout deterministic rather than inferred:
  // the production Dockerfile's runner stage copies from and starts
  // apps/claw-frontend/server.js on the strength of this value.
  outputFileTracingRoot: path.join(import.meta.dirname, '..', '..'),
  // Next.js dev server (turbopack) rejects HMR WebSocket connections
  // whose Host header isn't an explicitly trusted dev origin. Without
  // this list, `wss://<host>/_next/webpack-hmr` fails repeatedly and
  // React hydration can stall waiting for HMR handshake on the first
  // navigation, producing an "infinite loading" UX.
  // localhost stays in the list so dev access via either host works.
  allowedDevOrigins: devOrigins,
  // In the dev container, file events from the Windows bind mount never arrive, so
  // Turbopack missed edits to existing files until a restart. Poll instead, only where
  // the dev compose asks for polling (WATCHPACK_POLLING); keep it slow, since fast
  // polling saturated Docker's file share (docs/08-runtime-devops/build-system.md §4).
  ...(process.env.WATCHPACK_POLLING === 'true' ? { watchOptions: { pollIntervalMs: 2000 } } : {}),
  // The `typescript` dependency is aliased to `the TypeScript 7 npm compiler`
  // (the TypeScript 7 compiler, TS 7), which ships the the TypeScript 7 compiler CLI but does NOT expose the TypeScript
  // compiler API Next's built-in type-check needs. SWC handles the TS → JS
  // transpile during the build; `npm run typecheck` (the TypeScript 7 compiler --noEmit) enforces
  // type safety separately, so we skip Next's type-check here.
  typescript: {
    ignoreBuildErrors: true,
  },
  // NOTE: Next 16 removed the `eslint` config key and the built-in `next lint`
  // pass, so there is no eslint block here. Linting runs via `npm run lint`.
  // All deployments (local dev and self-hosted production) run behind nginx,
  // which proxies /api/v1/* to each backend service — see
  // infra/nginx/nginx.conf. This app never proxies API routes itself.

  // Static, request-independent security headers. The per-request
  // Content-Security-Policy (with its nonce) is set in middleware.ts because
  // it must vary per response. HSTS is safe here: the whole stack is HTTPS
  // (mkcert locally, real certs in prod) — see docs/08-runtime-devops/tls-setup.md.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            // Modern browsers dropped the legacy XSS auditor; `0` disables it
            // explicitly, which is the current OWASP guidance (the old filter
            // could itself be abused). CSP is the real XSS defence.
            key: 'X-XSS-Protection',
            value: '0',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            // camera/microphone are `self`, not `()`: the chat recorder
            // (voice and video notes) calls getUserMedia on our own origin, and
            // `()` blocked it in every browser before the permission prompt
            // could even appear. Third-party frames still get neither.
            // nginx sends the same value — keep infra/nginx/*.conf in step.
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), geolocation=(), browsing-topics=()',
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
        ],
      },
      {
        // The marketing videos, posters and Short thumbnails are named by what they
        // contain and replaced by a new file name, never edited in place, so a year
        // of browser and CDN caching is safe. See docs/05-frontend/seo-content-architecture.md.
        source: '/marketing/videos/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/:locale/billing',
        headers: [
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
          },
        ],
      },
      {
        source: '/:locale/billing/:path*',
        headers: [
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
          },
        ],
      },
      {
        source: '/billing',
        headers: [
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
          },
        ],
      },
      {
        source: '/billing/:path*',
        headers: [
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
          },
        ],
      },
    ];
  },
  async rewrites() {
    const devApiProxyTarget = process.env.CLAW_DEV_API_PROXY_TARGET?.replace(/\/$/, '');
    if (!devApiProxyTarget) return [];
    return [
      {
        source: '/api/v1/:path*',
        destination: `${devApiProxyTarget}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
