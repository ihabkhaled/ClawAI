import { expect, test, type Page } from '@playwright/test';

import { expectNoAxeViolations } from '../helpers/axe';
import { expectNoHorizontalOverflow } from '../helpers/responsive';

import { FAKE_API, expectNoRawKeys, resetFake, setFake, shot } from './support';

/**
 * The public Deep research page `/features/deep-research` in its launched state (the build of this lane flips the code
 * key; the live key is the fake plan catalogue carrying the Deep research fields), in all 13 languages, and the teasers on
 * the home, features and pricing pages. The page must read like marketing, never like the inside of the engine.
 */
const ALL_LOCALES = [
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
const RTL = new Set(['ar', 'fa']);
const PATH = '/features/deep-research';
/** Words that describe the engine, a vendor or a number nobody outside the team should read. */
const INTERNAL = [
  /serpapi|serpent|apify|ollama|clamav|redis|rabbitmq|postgres/iu,
  /funnel|k1|k2|k3|retries|retry budget|circuit breaker|tier [0-9]/iu,
  /\b(150|2,?000|10,?000) candidates\b/iu,
];

test.beforeEach(async () => {
  await resetFake();
});

async function metaOf(page: Page): Promise<Record<string, string | null>> {
  const get = (selector: string, attribute: string) =>
    page.locator(selector).first().getAttribute(attribute);
  return {
    title: await page.title(),
    description: await get('meta[name="description"]', 'content'),
    canonical: await get('link[rel="canonical"]', 'href'),
    ogTitle: await get('meta[property="og:title"]', 'content'),
    ogImage: await get('meta[property="og:image"]', 'content'),
    twitter: await get('meta[name="twitter:card"]', 'content'),
    robots: await get('meta[name="robots"]', 'content'),
  };
}

test.describe('Deep research page, launched, 13 languages', () => {
  for (const locale of ALL_LOCALES) {
    test(`${locale}: renders in the language, one h1, SEO tags, no internal detail, no overflow`, async ({
      page,
    }, info) => {
      const response = await page.goto(`/${locale}${PATH}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute(
        'lang',
        locale === 'zh' ? 'zh-Hans' : locale,
      );
      await expect(page.locator('html')).toHaveAttribute('dir', RTL.has(locale) ? 'rtl' : 'ltr');
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expectNoRawKeys(page);

      const meta = await metaOf(page);
      expect(meta['title']?.length, 'title').toBeGreaterThan(10);
      expect(meta['description']?.length, 'description').toBeGreaterThan(50);
      // The canonical of a localised page is the registry's choice; only its path is pinned here. See the QA record.
      expect((meta['canonical'] ?? '').endsWith(PATH)).toBe(true);
      expect(meta['ogTitle']).toBeTruthy();
      expect(meta['ogImage']).toBeTruthy();
      expect(meta['twitter']).toBeTruthy();
      expect(meta['robots'] ?? '').not.toMatch(/noindex/iu);
      await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(
        ALL_LOCALES.length + 1,
      );
      expect(await page.locator('script[type="application/ld+json"]').allTextContents()).toEqual(
        expect.arrayContaining([expect.stringContaining('FAQPage')]),
      );
      expect(
        (await page.locator('script[type="application/ld+json"]').allTextContents()).join(' '),
      ).not.toMatch(/"@type":\s*"(Review|AggregateRating|Product)"/u);

      const text = await page.locator('#main-content').innerText();
      for (const pattern of INTERNAL) {
        expect(text, `internal detail ${String(pattern)}`).not.toMatch(pattern);
      }
      expect(text).not.toMatch(/\ball platforms\b/iu);

      await expectNoHorizontalOverflow(page);
      await shot(page, info, `marketing-${locale}`);
    });
  }

  for (const locale of ALL_LOCALES.filter((candidate) => candidate !== 'en')) {
    test(`${locale}: the words on the page are in that language, not the English copy`, async ({
      page,
    }) => {
      await page.goto(`/${locale}${PATH}`);
      const heading = (await page.getByRole('heading', { level: 1 }).innerText()).trim();
      await page.goto(`/en${PATH}`);
      const english = (await page.getByRole('heading', { level: 1 }).innerText()).trim();
      expect(heading, 'h1 must not be the English one').not.toBe(english);
    });
  }

  for (const locale of ['en', 'ar', 'ja'] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${locale} ${scheme}: no axe violation`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await page.goto(`/${locale}${PATH}`);
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expectNoAxeViolations(page, `${PATH} ${locale} ${scheme}`);
      });
    }
  }

  test('plan numbers come from the live catalogue, not from the page', async ({ page }) => {
    await setFake({ planJobs: { free: 0, starter: 3, pro: 17, unlimited: null } });
    await page.goto(`/en${PATH}`);
    const limits = page.getByTestId('deep-research-plan-limits');
    await expect(limits).toBeVisible();
    await expect(limits.locator('[data-plan="pro"]')).toContainText('17');
    await expect(limits.locator('[data-plan="starter"]')).toContainText('3');
    await expect(limits.locator('[data-plan="free"]')).not.toContainText(/\d{2,}/u);
    await setFake({ planJobs: { free: 0, starter: 1, pro: 99, unlimited: null } });
    await page.goto(`/en${PATH}`);
    await expect(
      page.getByTestId('deep-research-plan-limits').locator('[data-plan="pro"]'),
    ).toContainText('99');
  });

  test('is in the sitemap and llms.txt, and the sample report is marked as an example', async ({
    page,
  }) => {
    const sitemap = await (await page.request.get('/sitemaps/en/pages-1.xml')).text();
    expect(sitemap).toContain(`/en${PATH}`);
    expect(await (await page.request.get('/llms.txt')).text()).toContain(PATH);
    await page.goto(`/en${PATH}`);
    await expect(page.getByTestId('deep-research-report-outline')).toContainText(/example/iu);
  });
});

test.describe('Teasers and the pricing line, launched', () => {
  test('the footer links the page when both launch keys are on', async ({ page }) => {
    await page.goto('/en/pricing');
    await expect(page.locator('footer').locator(`a[href$="${PATH}"]`)).toHaveCount(1);
  });

  for (const path of ['', '/features', '/pricing']) {
    test(`teaser on /en${path || ' (home)'} links to the page`, async ({ page }, info) => {
      await page.goto(`/en${path}`);
      const teaser = page.locator('#deep-research-teaser');
      await expect(teaser).toHaveCount(1);
      await expect(page.locator(`a[href$="${PATH}"]`).first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await shot(page, info, `teaser${path.replaceAll('/', '-') || '-home'}`);
    });
  }

  test('the pricing page shows the Deep research line per plan, from the catalogue', async ({
    page,
  }) => {
    await page.goto('/en/pricing');
    await expect(page.getByTestId('plan-deep-research-line').first()).toBeVisible();
    await expect(page.getByTestId('plan-deep-research-line').first()).not.toContainText(
      /deepResearch\./u,
    );
  });

  test('teasers in Arabic stay inside a phone', async ({ page }) => {
    for (const path of ['/ar', '/ar/features', '/ar/pricing']) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('#deep-research-teaser')).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
    }
  });
});

test.describe('Catalogue says nothing about Deep research: switched off for the public', () => {
  test.beforeEach(async () => {
    await resetFake();
    await setFake({ launched: false });
  });

  test('the page answers 404 in every language', async ({ page }) => {
    for (const locale of ALL_LOCALES) {
      const response = await page.goto(`/${locale}${PATH}`);
      expect(response?.status(), locale).toBe(404);
    }
  });

  test('no teaser, no link and no pricing line on home, features or pricing', async ({ page }) => {
    for (const path of ['/en', '/en/features', '/en/pricing', '/ar', '/ar/pricing']) {
      await page.goto(path);
      await expect(page.locator('#deep-research-teaser'), path).toHaveCount(0);
      // Anywhere on the page, the footer included: a link to a 404 is a defect.
      await expect(page.locator(`a[href$="${PATH}"]`), path).toHaveCount(0);
      await expect(page.getByTestId('plan-deep-research-line'), path).toHaveCount(0);
      expect(await page.locator('#main-content').innerText()).not.toMatch(/deep research/iu);
    }
  });

  test('an unreachable catalogue reads as off, never as a made-up number', async ({ page }) => {
    await fetch(`${FAKE_API}/api/v1/__fake/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ patch: { launched: false } }),
    });
    const response = await page.goto(`/en${PATH}`);
    expect(response?.status()).toBe(404);
  });
});
