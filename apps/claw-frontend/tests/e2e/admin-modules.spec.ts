import { expect, test, type Page } from '@playwright/test';

// Admin credentials from .env. Required for these tests to run.
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@claw.local';
function requirePassword(value: string | undefined): string {
  if (value === undefined || value === '') {
    throw new Error('Set ADMIN_PASSWORD to run this spec');
  }
  return value;
}
const ADMIN_PASSWORD = requirePassword(process.env.ADMIN_PASSWORD);

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/email/i).fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /sign in|login/i }).click();
  // Successful login redirects away from /login.
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 15_000 });
}

test.describe('Admin modules', () => {
  test('ai-action-policies: page loads with translated content + Add button', async ({ page }) => {
    await login(page);
    await page.goto('/admin/ai-action-policies');

    // PageHeader title text (in EN locale). The top bar repeats it, so the page's own is asked for.
    await expect(
      page.getByRole('main').getByRole('heading', { name: /AI Action Policies/ }),
    ).toBeVisible({
      timeout: 15_000,
    });
    // Add button is rendered with the translated label.
    const addBtn = page.getByRole('button', { name: /Add policy/ });
    await expect(addBtn).toBeVisible();
    // At least one seeded system-default badge is visible.
    await expect(page.getByText(/System default/).first()).toBeVisible();
    // No raw i18n key string ever rendered.
    await expect(page.getByText('admin.policies.title')).toHaveCount(0);
  });

  test('ai-action-policies: clicking Add opens the dialog', async ({ page }) => {
    await login(page);
    await page.goto('/admin/ai-action-policies');
    await page.getByRole('button', { name: /Add policy/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/Create policy/)).toBeVisible();
    // Cancel button closes it without submitting.
    await page.getByRole('button', { name: /Cancel/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('suggestion-rules: page loads with translated content + Add button', async ({ page }) => {
    await login(page);
    await page.goto('/admin/suggestion-rules');
    await expect(
      page.getByRole('main').getByRole('heading', { name: /Suggestion Trigger Rules/ }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('button', { name: /Add rule/ })).toBeVisible();
    await expect(page.getByText('admin.rules.title')).toHaveCount(0);
  });

  test('webhook-deliveries: page loads with filters + status select', async ({ page }) => {
    await login(page);
    await page.goto('/admin/webhook-deliveries');
    await expect(
      page.getByRole('main').getByRole('heading', { name: /Webhook Deliveries/ }),
    ).toBeVisible({
      timeout: 15_000,
    });
    // Filter inputs present.
    await expect(page.getByPlaceholder(/Filter by provider/)).toBeVisible();
    // Date column should never render the literal "Invalid Date" string.
    await expect(page.getByText('Invalid Date')).toHaveCount(0);
  });

  test('billing dashboard exposes protected revenue and subscription health', async ({ page }) => {
    await login(page);
    await page.goto('/admin/billing');
    await expect(
      page.getByRole('main').getByRole('heading', { name: /Billing dashboard/ }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/Revenue/).first()).toBeVisible();
    await expect(page.getByText(/Provider cost/).first()).toBeVisible();
    await expect(page.getByText(/Failed payments/).first()).toBeVisible();
  });

  test('plan pricing only offers immutable version publication', async ({ page }) => {
    await login(page);
    await page.goto('/admin/plans');
    const priceLink = page.locator('a[href$="/prices"]').first();
    await expect(priceLink).toBeVisible({ timeout: 15_000 });
    await priceLink.click();
    // Only the monthly price is published by hand; the other terms come from the interval discounts.
    await expect(page.getByLabel(/Billing period/)).toHaveCount(0);
    await expect(page.getByLabel(/Currency/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Create/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Edit/ })).toHaveCount(0);
  });
});
