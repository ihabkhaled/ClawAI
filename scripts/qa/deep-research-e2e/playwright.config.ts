import { defineConfig } from '@playwright/test';

/**
 * Headless browser lane for Deep research, against the PRODUCTION build served by `frontend-rig.mjs`
 * (https://claw.local:3100, same origin rules as the real site, /api/* sent to the local gateway).
 *
 * Run from apps/claw-frontend so axe-core resolves:
 *   NODE_PATH="$PWD/node_modules" (this config lives outside the app, so @playwright/test resolves through it)
 *   PLAYWRIGHT_BASE_URL=https://claw.local:3100 E2E_BASE_URL=https://claw.local:3100 \
 *   npm run slice:queue -- npx playwright test -c ../../scripts/qa/deep-research-e2e/playwright.config.ts
 *
 * Projects: `live-*` are the specs in ./specs (real backend, seeded users, fake vendor and model) at three device
 * classes; `reuse` runs the specs the feature slices wrote (deep-research-*.spec.ts in the frontend) on the same build.
 * Never opens a window (headless is forced). One worker: other agents share this machine.
 */
const base = process.env['PLAYWRIGHT_BASE_URL'] ?? 'https://claw.local:3100';
const common = {
  baseURL: base,
  ignoreHTTPSErrors: true,
  headless: true,
  trace: 'retain-on-failure' as const,
  screenshot: 'only-on-failure' as const,
};

export default defineConfig({
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [['list'], ['json', { outputFile: '../../../tmp/dr-e2e/results/playwright.json' }]],
  outputDir: '../../../tmp/dr-e2e/pw-output',
  projects: [
    {
      name: 'live-desktop',
      testDir: './specs',
      use: { ...common, viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'live-tablet',
      testDir: './specs',
      use: { ...common, viewport: { width: 820, height: 1180 }, hasTouch: true },
    },
    {
      name: 'live-phone',
      testDir: './specs',
      use: { ...common, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
    {
      name: 'reuse',
      testDir: '../../../apps/claw-frontend/tests/e2e',
      testMatch: /deep-research-.*\.spec\.ts$/u,
      use: { ...common, viewport: { width: 1440, height: 900 } },
    },
  ],
});
