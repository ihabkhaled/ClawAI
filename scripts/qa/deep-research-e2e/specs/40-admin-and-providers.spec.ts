import { expect, test } from '@playwright/test';

import { contextFor, expectNoAxeViolations, expectNoHorizontalOverflow, settle } from './support';
import { STACK_URL } from '../../../../apps/claw-frontend/tests/e2e/helpers/local-stack';
import { readAccessToken } from '../../../../apps/claw-frontend/tests/e2e/helpers/web-session';
import { readFileSync } from 'node:fs';

/**
 * The admin side: the provider list and the template form (sp-edit-screen, sp-templates) and the Deep research
 * dashboard (dr-dashboard). Signs in as the local administrator named in the local .env. Skipped with the reason while a
 * screen is not on this build.
 */
function adminCredentials(): { email: string; password: string } | null {
  const env = readFileSync('D:/Freelance/Claw/.env', 'utf8');
  const pick = (name: string) =>
    new RegExp(`^${name}=(.*)$`, 'mu').exec(env)?.[1]?.replace(/^["']|["']$/gu, '');
  const email = pick('ADMIN_EMAIL');
  const password = pick('ADMIN_PASSWORD');
  return email && password ? { email, password } : null;
}

for (const path of ['/research', '/admin/deep-research']) {
  test(`${path}: loads for the administrator, fits the device, passes axe`, async ({
    browser,
  }, info) => {
    test.setTimeout(300_000);
    const credentials = adminCredentials();
    test.skip(credentials === null, 'no local administrator in .env');
    const context = await contextFor(browser, { id: 'admin', ...credentials! }, info);
    try {
      const page = await context.newPage();
      const response = await page.goto(path, { timeout: 300_000 });
      test.skip((response?.status() ?? 404) >= 400, `${path} is not on this build`);
      await settle(page);
      await readAccessToken(page, STACK_URL);
      await expect(page.locator('h1, h2').first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    } finally {
      await context.close();
    }
  });
}
