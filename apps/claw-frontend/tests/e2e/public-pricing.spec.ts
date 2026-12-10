import { expect, test } from '@playwright/test';

test('serves live plan CTAs to an anonymous visitor with accessible controls', async ({
  page,
  context,
}) => {
  await context.clearCookies();
  // The page is rendered on the server from the live catalog, so a browser-side mock never reaches it:
  // the expectation comes from the same catalog.
  const response = await page.request.get('/api/pricing');
  expect(response.status()).toBe(200);
  const plans = (await response.json()) as { name: string }[];
  expect(plans.length).toBeGreaterThan(0);

  await page.goto('/en/pricing');

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('group')).toBeVisible();
  await expect(page.getByRole('link', { name: /start free|choose this plan/i })).toHaveCount(
    plans.length,
  );
  for (const plan of plans) {
    await expect(
      page.getByRole('heading', { level: 2, name: plan.name, exact: true }),
    ).toBeVisible();
  }
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(await page.evaluate(() => window.localStorage.getItem('claw-auth-storage'))).toBeNull();
});
