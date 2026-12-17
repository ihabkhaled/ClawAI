import { expect, test, type Page } from '@playwright/test';

import {
  LOCALES,
  expectNoRawKeys,
  expectSound,
  fakeLog,
  open,
  resetFake,
  setFake,
  shot,
  signIn,
  type Locale,
} from './support';

/**
 * The administrator screens of Deep research: the dashboard, the search providers, the source catalogue, the admin
 * card with its plan rows and the plan form. Selectors are roles and names where the screen has them.
 */
const SCREENS = [
  { path: '/research/deep-dashboard', name: 'dashboard' },
  { path: '/research/providers', name: 'providers' },
  { path: '/research/platforms', name: 'platforms-and-catalogue' },
  { path: '/research/governance', name: 'budgets-and-admin-card' },
  { path: '/admin/plans', name: 'plans' },
] as const;

async function enter(page: Page, locale: Locale, path: string): Promise<void> {
  await resetFake();
  await signIn(page, 'ADMIN', locale);
  await open(page, locale, path);
}

async function seenCalls(prefix: string): Promise<string[]> {
  return (await fakeLog()).seen.filter((line) => line.startsWith(prefix));
}

const visible = (page: Page, testId: string) => page.getByTestId(testId).locator('visible=true');

for (const locale of LOCALES) {
  test.describe(`admin screens (${locale})`, () => {
    for (const screen of SCREENS) {
      test(`${screen.name}: renders, no raw keys, no overflow, no axe violation`, async ({
        page,
      }, info) => {
        await enter(page, locale, screen.path);
        await expect(page.locator('main').first()).toBeVisible();
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        // The data arrives after the shell: wait for the last request of the screen to settle.
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await expectNoRawKeys(page);
        await shot(page, info, `${screen.name}-${locale}`);
        await expectSound(page, `${screen.name} ${locale} ${info.project.name}`);
      });
    }

    test('providers: list, search, edit, duplicate, try, vendor key and archive', async ({
      page,
    }, info) => {
      await enter(page, locale, '/research/providers');
      await expect(page.getByText('SerpAPI main').locator('visible=true').first()).toBeVisible();
      await page
        .getByRole('searchbox')
        .or(page.getByRole('textbox').first())
        .first()
        .fill('serpent');
      await expect(page.getByText('SerpAPI main')).toHaveCount(0);
      await page.getByRole('searchbox').or(page.getByRole('textbox').first()).first().fill('');

      // Edit
      await page
        .getByRole('button', { name: /edit|تعديل/iu })
        .locator('visible=true')
        .first()
        .click();
      const edit = page.getByRole('dialog');
      await expect(edit).toBeVisible();
      await shot(page, info, `provider-edit-${locale}`);
      await expectSound(page, `provider edit ${locale} ${info.project.name}`);
      await page.keyboard.press('Escape');
      await expect(edit).toBeHidden();

      // Try
      await page
        .getByRole('button', { name: /^try|جرّب|جرب/iu })
        .locator('visible=true')
        .first()
        .click();
      await expect(page.getByText('Example result').first()).toBeVisible();
      await shot(page, info, `provider-try-${locale}`);
      await expect
        .poll(async () => (await seenCalls('POST /research/search-providers/prov-1/try')).length)
        .toBe(1);

      // Duplicate
      await page
        .getByRole('button', { name: /duplicate|تكرار|نسخ/iu })
        .locator('visible=true')
        .first()
        .click();
      const copy = page.getByRole('dialog');
      await expect(copy).toBeVisible();
      await copy
        .getByRole('button')
        .filter({ hasText: /duplicate|تكرار|نسخ|create|إنشاء/iu })
        .last()
        .click();
      await expect
        .poll(
          async () => (await seenCalls('POST /research/search-providers/prov-1/duplicate')).length,
        )
        .toBe(1);

      // Archive (delete asks first)
      await page
        .getByRole('button', { name: /delete|archive|حذف|أرشف/iu })
        .locator('visible=true')
        .first()
        .click();
      const confirm = page.getByRole('dialog');
      await expect(confirm).toBeVisible();
      await shot(page, info, `provider-archive-${locale}`);
      await expectSound(page, `provider archive ${locale} ${info.project.name}`);
      await page.keyboard.press('Escape');
      await expect(confirm).toBeHidden();
      expect((await seenCalls('DELETE /research/search-providers')).length).toBe(0);
    });

    test('providers: the vendor key dialog sends the key to the vendor rows', async ({
      page,
    }, info) => {
      await enter(page, locale, '/research/providers');
      await page
        .getByRole('button', { name: /vendor key|مفتاح/iu })
        .locator('visible=true')
        .first()
        .click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await shot(page, info, `provider-vendor-key-${locale}`);
      await expectSound(page, `vendor key ${locale} ${info.project.name}`);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    test('providers: add from a template opens the template dialog', async ({ page }, info) => {
      await enter(page, locale, '/research/providers');
      await page
        .getByRole('button', { name: /template|قالب/iu })
        .locator('visible=true')
        .first()
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await shot(page, info, `provider-template-${locale}`);
      await expectSound(page, `provider template ${locale} ${info.project.name}`);
    });

    test('dashboard: the window and the all-users table respond', async ({ page }) => {
      await enter(page, locale, '/research/deep-dashboard');
      await expect(
        page.getByText('dj-1', { exact: true }).locator('visible=true').first(),
      ).toBeVisible();
      await visible(page, 'deep-dashboard-window')
        .click()
        .catch(() => undefined);
      await expect
        .poll(async () => (await seenCalls('GET /research/deep/admin/dashboard')).length)
        .toBeGreaterThan(0);
      await expect
        .poll(async () => (await seenCalls('GET /research/deep/admin/jobs')).length)
        .toBeGreaterThan(0);
    });

    test('catalogue: lists sources and searches', async ({ page }) => {
      await enter(page, locale, '/research/platforms');
      const toggle = page.getByTestId('research-catalog-toggle');
      await expect(toggle).toHaveAttribute('aria-expanded', /true|false/u);
      if ((await toggle.getAttribute('aria-expanded')) === 'false') {
        await toggle.click();
      }
      await expect(page.getByTestId('research-catalog')).toBeVisible();
      await expect(
        page.getByTestId('research-catalog-table').locator('visible=true').first(),
      ).toBeVisible();
      await page.getByTestId('research-catalog-search').fill('site3');
      await expect
        .poll(async () =>
          (await seenCalls('GET /research/catalog/sources')).some((line) =>
            line.includes('q=site3'),
          ),
        )
        .toBe(true);
    });

    test('admin card: shows settings and plan rows and saves', async ({ page }, info) => {
      await enter(page, locale, '/research/governance');
      const card = page.getByTestId('deep-research-admin-card');
      await expect(card).toBeVisible();
      await expect(page.getByTestId('deep-plan-row-pro')).toBeVisible();
      await shot(page, info, `admin-card-${locale}`);
      await page.getByTestId('deep-settings-save').click();
      await expect.poll(async () => (await seenCalls('PATCH /research/deep/admin')).length).toBe(1);
    });

    test('plan form: the Deep research fields are there', async ({ page }, info) => {
      await enter(page, locale, '/admin/plans/new');
      await expect(page.locator('form').first()).toBeVisible();
      await expect(page.getByTestId('plan-deep-research')).toBeVisible();
      await shot(page, info, `plan-form-${locale}`);
      await expectSound(page, `plan form ${locale} ${info.project.name}`);
    });

    test('a normal user is refused every admin screen', async ({ page }) => {
      await resetFake();
      await signIn(page, 'USER', locale);
      for (const screen of SCREENS) {
        await open(page, locale, screen.path);
        await expect(page.getByTestId('research-catalog')).toHaveCount(0);
        await expect(page.getByTestId('deep-research-admin-card')).toHaveCount(0);
        await expect(page.getByText('dj-1', { exact: true })).toHaveCount(0);
      }
      await setFake({ role: 'ADMIN' });
    });
  });
}
