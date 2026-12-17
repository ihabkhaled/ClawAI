import { expect, test, type Page } from '@playwright/test';

import { expectNoAxeViolations } from './helpers/axe';
import { expectNoHorizontalOverflow } from './helpers/responsive';
import { settle } from './helpers/settle';

/**
 * The public Deep research page and "How we read the web", signed out.
 *
 * Deep research has two launch states and this spec proves BOTH against the stack it is pointed at:
 * - not launched: `/en/features/deep-research` answers 404 and is in no sitemap, `llms.txt`,
 *   home page, features hub or pricing page (an unreleased feature is never advertised);
 * - launched: one h1, FAQ structured data, canonical and 13 hreflang links, in the sitemap and
 *   `llms.txt`, the teaser on home, features and pricing, right-to-left in Arabic, no sideways
 *   scroll on a phone, no axe violations in both themes.
 * "How we read the web" is public in both states.
 *
 * Run, from apps/claw-frontend: `npx playwright test tests/e2e/deep-research-marketing.spec.ts`
 * (PLAYWRIGHT_BASE_URL=https://claw.local for the local stack). Local targets only.
 */
const LOCAL_HOSTS = new Set(['claw.local', 'localhost', '127.0.0.1']);
const DEEP_PATH = '/features/deep-research';
const READING_PATH = '/how-we-read-the-web';
const LOCALES = [
  'ar',
  'de',
  'en',
  'es',
  'fa',
  'fr',
  'hi',
  'it',
  'ja',
  'pt',
  'ru',
  'th',
  'zh',
] as const;

function isLocalTarget(): boolean {
  try {
    return LOCAL_HOSTS.has(
      new URL(process.env['PLAYWRIGHT_BASE_URL'] ?? 'http://localhost:3000').hostname,
    );
  } catch {
    return false;
  }
}

test.use({ ignoreHTTPSErrors: isLocalTarget() });

async function isLaunched(page: Page): Promise<boolean> {
  const response = await page.request.get(`/en${DEEP_PATH}`, { failOnStatusCode: false });
  return response.status() === 200;
}

test.describe('Deep research page: both launch states', () => {
  test('is either fully live or fully absent', async ({ page }) => {
    test.setTimeout(300_000);
    const launched = await isLaunched(page);
    const sitemapIndex = await (await page.request.get('/sitemap.xml')).text();
    const enSitemap = await (await page.request.get('/sitemaps/en/pages-1.xml')).text();
    const llms = await (await page.request.get('/llms.txt')).text();

    expect(sitemapIndex.length).toBeGreaterThan(0);
    expect(enSitemap.includes(`/en${DEEP_PATH}`), 'sitemap').toBe(launched);
    expect(llms.includes(DEEP_PATH), 'llms.txt').toBe(launched);

    for (const path of ['/en', '/en/features', '/en/pricing']) {
      await page.goto(path, { timeout: 300_000 });
      await settle(page);
      const teaser = page.locator('#deep-research-teaser');
      await expect(teaser, path).toHaveCount(launched ? 1 : 0);
      await expect(page.locator(`a[href$="${DEEP_PATH}"]`), path).toHaveCount(launched ? 1 : 0);
    }

    if (!launched) {
      const response = await page.goto(`/en${DEEP_PATH}`, { timeout: 300_000 });
      expect(response?.status()).toBe(404);
      return;
    }

    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto(`/en${DEEP_PATH}`, { timeout: 300_000 });
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await settle(page);
      await expectNoAxeViolations(page, `${DEEP_PATH} ${scheme} desktop`);
      await page.setViewportSize({ width: 390, height: 844 });
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page, `${DEEP_PATH} ${scheme} phone`);
      await page.setViewportSize({ width: 1280, height: 800 });
    }

    expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toMatch(
      /\/en\/features\/deep-research$/u,
    );
    await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(LOCALES.length + 1);
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
    expect(await page.locator('script[type="application/ld+json"]').allTextContents()).toEqual(
      expect.arrayContaining([expect.stringContaining('FAQPage')]),
    );
    await expect(page.getByTestId('deep-research-report-outline')).toContainText(/example/iu);

    await page.goto(`/ar${DEEP_PATH}`, { timeout: 300_000 });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expectNoHorizontalOverflow(page);
  });
});

test.describe('How we read the web: public in both states', () => {
  for (const locale of ['en', 'ar'] as const) {
    test(`${locale}: one h1, the reader's name, the company address, indexable`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const response = await page.goto(`/${locale}${READING_PATH}`, { timeout: 300_000 });
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 2 })).toHaveCount(4);
      await expect(page.locator('main, body')).toContainText('ClawAI-ResearchBot');
      await expect(page.locator('main, body')).toContainText('robots.txt');
      await expect(page.locator('a[href^="mailto:"]').first()).toBeVisible();
      const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
      expect(canonical?.endsWith(`/${locale}${READING_PATH}`)).toBe(true);
      await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(LOCALES.length + 1);
      await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
      if (locale === 'ar') {
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      }
      await settle(page);
      await expectNoAxeViolations(page, `${READING_PATH} ${locale} desktop`);
      await page.setViewportSize({ width: 390, height: 844 });
      await expectNoHorizontalOverflow(page);
    });
  }

  test('is in the sitemap and llms.txt', async ({ page }) => {
    const enSitemap = await (await page.request.get('/sitemaps/en/pages-1.xml')).text();
    const llms = await (await page.request.get('/llms.txt')).text();

    expect(enSitemap).toContain(`/en${READING_PATH}`);
    expect(llms).toContain(READING_PATH);
  });
});
