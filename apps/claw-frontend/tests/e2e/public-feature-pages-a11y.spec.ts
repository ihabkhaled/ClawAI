import { expect, test } from '@playwright/test';

import { expectNoAxeViolations } from './helpers/axe';
import { expectNoHorizontalOverflow } from './helpers/responsive';
import { settle } from './helpers/settle';

/**
 * The public pages of the gated features and the pricing page that lists them, signed out, in both
 * themes: WCAG A and AA by axe, one h1, and no sideways scroll on a phone.
 *
 * Run, from apps/claw-frontend: `npx playwright test tests/e2e/public-feature-pages-a11y.spec.ts`
 * (set PLAYWRIGHT_BASE_URL=https://claw.local for the local stack).
 */
const PAGES = [
  '/en/pricing',
  '/en/features/live-intelligence',
  '/en/features/threads',
  '/en/features/highlight-studio',
  '/en/threads/discover',
] as const;

const LOCAL_HOSTS = new Set(['claw.local', 'localhost', '127.0.0.1']);

function isLocalTarget(): boolean {
  try {
    return LOCAL_HOSTS.has(
      new URL(process.env['PLAYWRIGHT_BASE_URL'] ?? 'http://localhost:3000').hostname,
    );
  } catch {
    return false;
  }
}

// Trust the local dev certificate for the local host only; never for a real host.
test.use({ ignoreHTTPSErrors: isLocalTarget() });

for (const path of PAGES) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${path} (${scheme}): no axe violations, one h1, fits a phone`, async ({ page }) => {
      test.setTimeout(420_000);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto(path, { timeout: 300_000 });
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await settle(page);
      await expectNoAxeViolations(page, `${path} ${scheme} desktop`);

      await page.setViewportSize({ width: 390, height: 844 });
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page, `${path} ${scheme} phone`);
    });
  }
}
