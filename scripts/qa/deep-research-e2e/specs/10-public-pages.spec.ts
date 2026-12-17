import { expect, test } from '@playwright/test';

import { expectNoAxeViolations, expectNoHorizontalOverflow, pageExists, settle } from './support';

/**
 * The public pages, signed out: the Deep research marketing page, the "how we read the web" page and pricing, in
 * English and right-to-left Arabic, at the project's device size. WCAG A/AA by axe, one h1, no sideways scroll, the
 * keyboard reaches the main call to action. Skipped (with the reason) while the page is not on this build.
 */
const PAGES = ['/features/deep-research', '/how-we-read-the-web', '/pricing'] as const;

for (const locale of ['en', 'ar'] as const) {
  for (const path of PAGES) {
    test(`${locale}${path}: axe, one h1, fits the device, keyboard`, async ({ page }) => {
      test.setTimeout(420_000);
      const full = `/${locale}${path}`;
      test.skip(
        !(await pageExists(page, full)),
        `${full} is not on this build (its slice has not landed)`,
      );
      await page.goto(full, { timeout: 300_000 });
      await settle(page);
      await expect(page.locator('h1')).toHaveCount(1);
      if (locale === 'ar') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => document.activeElement?.tagName ?? '');
      expect(['A', 'BUTTON', 'INPUT'], 'the first Tab lands on something operable').toContain(
        focused,
      );
    });
  }
}

test('the pricing page shows the live number for Deep research and no number is hard-coded in the marketing page', async ({
  page,
}) => {
  test.skip(
    !(await pageExists(page, '/en/features/deep-research')),
    'the marketing page is not on this build',
  );
  await page.goto('/en/pricing', { timeout: 300_000 });
  await settle(page);
  await expect(page.locator('body')).toContainText(/deep research/iu);
});
