import { expect, test, type Page } from '@playwright/test';

import { findAxeViolations } from './helpers/axe';
import {
  NO_STACK_CREDENTIALS,
  canRunOnStack,
  openLocalStack,
  openSignedInContext,
  type CreatedUser,
  type LocalStack,
} from './helpers/local-stack';
import { expectNoHorizontalOverflow } from './helpers/responsive';
import { settle } from './helpers/settle';

/**
 * Research runs (the sidebar's "Research" entry) and Live in English, Arabic and Persian, on a phone: axe finds no
 * serious or critical violation, the document direction follows the language, and nothing scrolls sideways.
 * Lesser findings are printed, not failed.
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/research-live-a11y.spec.ts
 */
test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

const PHONE = { width: 390, height: 844 };
const PAGE_TIMEOUT_MS = 150_000;
const PAGES = ['research/runs', 'live'];
const LANGUAGES = [
  { code: 'en', preference: 'EN', dir: 'ltr' },
  { code: 'ar', preference: 'AR', dir: 'rtl' },
  { code: 'fa', preference: 'FA', dir: 'rtl' },
] as const;
const BLOCKING = /\[(?:serious|critical)\]/u;

let stack: LocalStack;
const accounts = new Map<string, CreatedUser>();

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(300_000);
  stack = await openLocalStack();
  for (const { code, preference } of LANGUAGES) {
    const account = await stack.createUser(`a11y${code}`, { isAdmin: true });
    // A signed-in page takes the account's own language, so each language needs its own account.
    const saved = await stack.call(account.accessToken, 'PATCH', '/users/me/preferences', {
      languagePreference: preference,
    });
    if (saved.status !== 200) {
      throw new Error(
        `language preference ${preference} failed with status ${String(saved.status)}`,
      );
    }
    accounts.set(code, {
      ...account,
      user: { ...account.user, languagePreference: preference } as typeof account.user,
    });
  }
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { timeout: PAGE_TIMEOUT_MS });
  await expect(page.locator('#main-content > *').first()).toBeVisible({ timeout: 120_000 });
  await settle(page);
}

for (const { code, dir } of LANGUAGES) {
  for (const route of PAGES) {
    test(`/${code}/${route} on a phone: no serious or critical axe violation`, async ({
      browser,
    }) => {
      test.setTimeout(420_000);
      const account = accounts.get(code);
      if (account === undefined) {
        throw new Error(`no ${code} account`);
      }
      const context = await openSignedInContext(browser, account, PHONE);
      const page = await context.newPage();
      await open(page, `/${code}/${route}`);

      await expect(page.locator('html')).toHaveAttribute('dir', dir);
      await expectNoHorizontalOverflow(page);
      const found = await findAxeViolations(page, '#main-content');
      console.log(`${code}/${route}: ${String(found.length)} axe findings\n${found.join('\n')}`);
      expect(found.filter((line) => BLOCKING.test(line))).toEqual([]);
      await context.close();
    });
  }
}
