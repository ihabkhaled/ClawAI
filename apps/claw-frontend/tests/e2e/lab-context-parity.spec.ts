import os from 'node:os';
import path from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { readAccessToken } from './helpers/web-session';

/**
 * Chat-surface parity (rules/59): the lab pages and Compare carry the same grouped "+" menu as
 * the chat composer (Attach, Context, Tools). The "+" must be on screen and unclipped at phone,
 * tablet, landscape and desktop widths and in Arabic RTL, its Context section must offer the
 * pack picker (a lab has no thread yet, so the choice rides with the run), the Prompt library
 * must be one of its rows, and picking a pack must tick it.
 *
 * Drives the real UI against the live dev stack (https://claw.local).
 */

const BASE = process.env['E2E_BASE_URL'] ?? 'https://claw.local';
const EMAIL = process.env['E2E_ADMIN_EMAIL'] ?? 'admin@claw.local';
function requirePassword(value: string | undefined): string {
  if (value === undefined || value === '') {
    throw new Error('Set ADMIN_PASSWORD to run this spec');
  }
  return value;
}
const PASSWORD = requirePassword(process.env['E2E_ADMIN_PASSWORD']);
const SHOT_DIR = process.env['E2E_SHOT_DIR'] ?? '';
const PACK_NAME = 'E2E lab parity pack';

// One sign-in for the whole file: the login endpoint is rate limited, and a session saved to a
// temp file is what every case reuses.
const STATE_FILE = path.join(os.tmpdir(), 'claw-lab-context-parity-state.json');

type Case = { name: string; width: number; height: number; locale: 'en' | 'ar' };

const CASES: Case[] = [
  { name: 'mobile-360', width: 360, height: 740, locale: 'en' },
  { name: 'mobile-390', width: 390, height: 844, locale: 'en' },
  { name: 'tablet-768', width: 768, height: 1024, locale: 'en' },
  { name: 'landscape-844x390', width: 844, height: 390, locale: 'en' },
  { name: 'desktop-1366', width: 1366, height: 768, locale: 'en' },
  { name: 'rtl-ar-390', width: 390, height: 844, locale: 'ar' },
];

const PAGES = [
  { slug: 'best-of-n', path: '/chat/best-of-n' },
  { slug: 'compare', path: '/chat/compare' },
] as const;

const NAMES = {
  en: { context: 'Context', library: 'Prompt library' },
  ar: { context: 'السياق', library: 'مكتبة الأوامر' },
} as const;

// The label gains a count once something is selected, so match the stable prefix.
const ADD_BUTTON_NAME = { en: /^Add to message/, ar: /^إضافة إلى الرسالة/ } as const;
const MENU = '[data-radix-popper-content-wrapper]';

const LANGUAGE_LABEL = { en: 'English', ar: 'العربية' } as const;

test.use({ ignoreHTTPSErrors: true, baseURL: BASE });

async function login(page: Page): Promise<void> {
  await page.goto(`${BASE}/login`);
  await page.getByRole('textbox', { name: /email|البريد/i }).fill(EMAIL);
  await page.locator('input#password').fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(dashboard|chat)/, { timeout: 45_000 });
}

/** The language is saved on the account, so a case sets it through the menu and puts it back. */
async function useLanguage(page: Page, locale: 'en' | 'ar'): Promise<void> {
  // The button reads "EN English, ..."; on a narrow bar it sits inside the overflow panel.
  const switcher = page.getByRole('button', { name: /^(EN English|AR العربية),/ });
  const overflow = page.getByTestId('topbar-overflow-trigger').filter({ visible: true });
  await expect(switcher.or(overflow).first()).toBeVisible({ timeout: 30_000 });
  if (await overflow.isVisible()) {
    await overflow.click();
  }
  await switcher.first().click();
  await page.getByRole('menuitem', { name: LANGUAGE_LABEL[locale] }).click();
  // Closes the overflow panel when it was opened; harmless otherwise.
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
}

async function expectOnScreen(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  if (box === null || viewport === null) {
    return;
  }
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.width).toBeGreaterThan(0);
}

let packId = '';

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, storageState: undefined });
  await login(page);
  const headers = { Authorization: `Bearer ${await readAccessToken(page, BASE)}` };
  // Saved after the token call: it rotates the refresh cookie, and the cases need the new one.
  await page.context().storageState({ path: STATE_FILE });
  const created = await page.request.post(`${BASE}/api/v1/context-packs`, {
    headers,
    data: { name: PACK_NAME },
  });
  expect(created.ok()).toBe(true);
  const body = (await created.json()) as { id?: string; data?: { id?: string } };
  packId = body.id ?? body.data?.id ?? '';
  await page.close();
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, storageState: STATE_FILE });
  const headers = { Authorization: `Bearer ${await readAccessToken(page, BASE)}` };
  if (packId !== '') {
    await page.request.delete(`${BASE}/api/v1/context-packs/${packId}`, { headers });
  }
  await page.close();
});

for (const c of CASES) {
  for (const lab of PAGES) {
    test.describe(`${lab.slug} @ ${c.name}`, () => {
      test.use({ viewport: { width: c.width, height: c.height }, storageState: STATE_FILE });

      test.afterEach(async ({ page }) => {
        if (c.locale !== 'en') {
          await useLanguage(page, 'en');
        }
        // Every page load rotates the refresh cookie: the next case starts from the new one.
        await page.context().storageState({ path: STATE_FILE });
      });

      test('the "+" menu is visible, offers Context and Prompt library, and a picked pack ticks', async ({
        page,
      }) => {
        test.setTimeout(90_000);
        await page.goto(`${BASE}${lab.path}`);
        if (c.locale !== 'en') {
          await useLanguage(page, c.locale);
        }

        const add = page.getByRole('button', { name: ADD_BUTTON_NAME[c.locale] });
        await expect(add.first()).toBeVisible({ timeout: 30_000 });
        await expectOnScreen(page, add.first());
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        ).toBe(true);

        await add.first().click();
        const menu = page.locator(MENU).first();
        await expect(menu.getByRole('button', { name: NAMES[c.locale].library })).toBeVisible();
        await menu
          .getByRole('region', { name: NAMES[c.locale].context, exact: true })
          .getByRole('button')
          .first()
          .click();
        const pack = page.getByRole('checkbox').first();
        await expect(pack).toBeVisible();
        await pack.click();
        await expect(pack).toHaveAttribute('aria-checked', 'true');
        await expectOnScreen(page, page.locator('[data-radix-popper-content-wrapper]').first());
        if (SHOT_DIR !== '') {
          await page.screenshot({ path: `${SHOT_DIR}/${lab.slug}-${c.name}.png` });
        }
        await pack.click();
      });
    });
  }
}
