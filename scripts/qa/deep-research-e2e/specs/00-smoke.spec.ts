import { expect, test } from '@playwright/test';

import { STACK_URL, expectNoHorizontalOverflow, seeded, settle } from './support';

/**
 * The rig itself: the production build answers, the same-origin API proxy reaches the real gateway, and a person can
 * sign in through the real login form (no pre-made cookie) as a seeded user.
 */
test('the production build serves the login page and the API proxy reaches the gateway', async ({
  page,
}) => {
  const response = await page.goto('/en/login', { timeout: 120_000 });
  expect(response?.status()).toBe(200);
  const api = await page.request.get(`${STACK_URL}/api/v1/auth/bot-check/config`, {
    failOnStatusCode: false,
  });
  expect(api.status(), 'the public bot-check config answers through the rig').toBeLessThan(500);
  await expectNoHorizontalOverflow(page);
});

test('a seeded Pro user signs in through the real form', async ({ page }, info) => {
  // One real form sign-in per run (desktop): the login limit is never met. The other devices only prove the form fits.
  if (info.project.name !== 'live-desktop') {
    await page.goto('/login', { timeout: 120_000 });
    await expect(page.locator('input#password')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    return;
  }
  const user = seeded('pro');
  await page.goto('/login', { timeout: 120_000 });
  await page.getByRole('textbox', { name: /email|البريد/iu }).fill(user.email);
  await page.locator('input#password').fill(user.password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(dashboard|chat)/u, { timeout: 90_000 });
  await settle(page);
  await expect(page.locator('body')).not.toContainText(/something went wrong|application error/iu);
});
