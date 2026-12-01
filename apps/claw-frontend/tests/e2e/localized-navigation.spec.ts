import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  NO_STACK_CREDENTIALS,
  canRunOnStack,
  openLocalStack,
  openSignedInContext,
  type LocalStack,
  type Session,
} from './helpers/local-stack';
import { settle } from './helpers/settle';

/**
 * Every portal address carries a language (`/en/...`), while the navigation is written without one.
 * The shell must compare them without it: the current entry is marked and its group is open.
 * (The route gate has the same mismatch and waits for the owner's decision; nothing here asserts it.)
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/localized-navigation.spec.ts
 */
test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

let stack: LocalStack;
let operator: Session;

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(240_000);
  stack = await openLocalStack();
  operator = await stack.createUser('navadmin', { isAdmin: true });
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

async function open(context: BrowserContext, path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(path, { timeout: 150_000 });
  await expect(page.locator('aside nav a').first()).toBeAttached({ timeout: 90_000 });
  await settle(page);
  return page;
}

test('the current page is marked in the sidebar and its group is open', async ({ browser }) => {
  test.setTimeout(420_000);
  const context = await openSignedInContext(browser, operator);
  const page = await open(context, '/en/research/governance');

  const current = page.locator('aside nav a[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveAttribute('href', /\/research\/governance$/);
  await expect(current).toBeVisible();
  await context.close();
});
