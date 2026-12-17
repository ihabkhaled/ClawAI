import { defineConfig } from '@playwright/test';

/**
 * The Deep research browser lane: headless, against the test build and the fake API of
 * `scripts/qa/deep-research-browser` (never the shared local stack, never production).
 *
 *   npm run slice:queue -- node ../../scripts/qa/deep-research-browser/build.mjs     (once per code change)
 *   node ../../scripts/qa/deep-research-browser/rig.mjs start
 *   npm run slice:queue -- npx playwright test -c playwright.deep-research-browser.config.ts
 *   node ../../scripts/qa/deep-research-browser/rig.mjs stop
 *
 * The same specs run at phone 360, tablet 820 and desktop 1440; each spec loops English and Arabic itself.
 * One worker: the fake API holds one scenario at a time.
 */
const base = process.env['DR_BROWSER_WEB'] ?? 'http://127.0.0.1:3210';

export default defineConfig({
  testDir: './tests/e2e/deep-research-browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [['list'], ['json', { outputFile: '../../tmp/dr-browser/results.json' }]],
  outputDir: '../../tmp/dr-browser/output',
  use: {
    baseURL: base,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 60_000,
  },
  projects: [
    {
      name: 'phone-360',
      use: { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true },
    },
    { name: 'tablet-820', use: { viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: 'desktop-1440', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
