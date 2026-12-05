import { expect, test, type Page } from '@playwright/test';

// Admin credentials from .env. Required for this spec to run.
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@claw.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
// A non-admin user id on the stack under test. The spec adds $5 and takes it back.
const TARGET_USER_ID = process.env.QA_CREDIT_TARGET_USER_ID ?? '';

test.skip(
  ADMIN_PASSWORD === '' || TARGET_USER_ID === '',
  'Set ADMIN_PASSWORD and QA_CREDIT_TARGET_USER_ID',
);
test.use({ ignoreHTTPSErrors: true });

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/email/i).fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /sign in|login/i }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 15_000 });
}

async function adjust(page: Page, amount: string, reason: string): Promise<void> {
  await page.getByLabel('User ID').fill(TARGET_USER_ID);
  await page.getByLabel('Amount (USD)').fill(amount);
  await page.getByLabel('Reason').fill(reason);
  await page.getByRole('button', { name: 'Apply' }).click();
}

test.describe('Admin credit page', () => {
  test('adds credit to a user, shows the balance, then takes it back', async ({ page }) => {
    await login(page);
    await page.goto('/admin/credit');
    await expect(
      page.locator('#main-content').getByRole('heading', { name: 'User credit' }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('adminCredit.title')).toHaveCount(0);

    await adjust(page, '5', 'QA e2e goodwill credit');
    await expect(page.getByText(TARGET_USER_ID)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Purchased credit')).toBeVisible();

    await adjust(page, '-5', 'QA e2e goodwill revert');
    await expect(page.getByRole('button', { name: 'Apply' })).toBeEnabled();
  });

  test('refuses a short reason and a zero amount before calling the API', async ({ page }) => {
    await login(page);
    await page.goto('/admin/credit');
    await adjust(page, '0', 'x');
    await expect(page.getByText('Enter a non-zero amount')).toBeVisible();
    await expect(page.getByText('Give a reason of at least 8 characters')).toBeVisible();
  });

  test('renders in Arabic, right to left', async ({ page }) => {
    await login(page);
    await page.goto('/ar/admin/credit');
    await expect(
      page.locator('#main-content').getByRole('heading', { name: 'رصيد المستخدمين' }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  for (const [label, width, height] of [
    ['phone-portrait', 375, 812],
    ['phone-landscape', 812, 375],
    ['tablet-portrait', 768, 1024],
    ['desktop', 1280, 800],
  ] as const) {
    test(`fits the screen on ${label} without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await login(page);
      await page.goto('/admin/credit');
      await expect(
        page.locator('#main-content').getByRole('heading', { name: 'User credit' }),
      ).toBeVisible({ timeout: 15_000 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({
        path: `../../docs/qa-evidence/screenshots/admin-credit-${label}.png`,
      });
    });
  }
});
