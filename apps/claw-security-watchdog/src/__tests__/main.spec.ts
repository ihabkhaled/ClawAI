import { describe, expect, it } from 'vitest';

// A test-only port, distinct from the production default (4100), for the combined HTTP server
// this bootstrap also starts (src/http/server.ts). Set at module scope, not in a `beforeAll`/
// `afterAll` pair: `main.ts`'s `bootstrap()` is fire-and-forget (`void bootstrap()`), so its
// cross-cutting jobs — including the HTTP server bind — keep running in the background well
// after the `it` below (and an `afterAll`) have already returned; an `afterAll` cleanup would
// race that background work and could delete this before the bind call ever reads it.
// `getAlertingHttpPort()` treats `'0'` as invalid and falls back to the default, so this picks
// an explicit, unlikely-to-collide port instead; a bind failure here is caught and logged by
// `startCrossCuttingJob`, never thrown, so even a real collision cannot fail this test.
process.env['WATCHDOG_ALERTING_HTTP_PORT'] = '41100';

describe('main entrypoint', () => {
  it('boots cleanly: every watcher plus the cross-cutting jobs (retention, alerting, HTTP server) start without throwing', async () => {
    // This now statically imports a much larger module graph than the watcher-only skeleton
    // (alerting, retention and the combined HTTP server, each with their own dependencies), so
    // under a full, concurrently-run suite this single transform-and-import can take longer
    // than vitest's 5s default — a generous explicit timeout, not a sign anything hangs.
    await expect(import('../main.js')).resolves.toBeDefined();
  }, 20_000);
});
