import { defineConfig } from '@playwright/test';

/**
 * The platform-connections browser lane: headless, against the test build and the fake API of
 * `scripts/qa/deep-research-browser` (never the shared local stack, never production). Run it in Linux with
 * `scripts/qa/connections-browser/run.sh all`; it sets PLUGIN_E2E_FAKE=1 so the specs sign in to the fake API.
 * One worker: the fake API holds one scenario at a time. Viewports, language and colour scheme are set by the specs.
 */
const base = process.env['DR_BROWSER_WEB'] ?? 'http://127.0.0.1:3210';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch:
    /(plugin-(connect-and-consent-cards|connections-page|connections-matrix|connections-states)|mobile-menu)\.spec\.ts/u,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [
    ['list'],
    ['json', { outputFile: '../../tmp/plugin-connections-browser/results.json' }],
  ],
  outputDir: '../../tmp/plugin-connections-browser/output',
  use: {
    baseURL: base,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 60_000,
  },
});
