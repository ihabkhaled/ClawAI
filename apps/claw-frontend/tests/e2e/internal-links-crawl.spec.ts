import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  NO_STACK_CREDENTIALS,
  canRunOnStack,
  openLocalStack,
  openSignedInContext,
  type CreatedUser,
  type LocalStack,
} from './helpers/local-stack';
import { settle } from './helpers/settle';

/**
 * Signed-in crawl: every internal link in the sidebar and in the content of each page it leads to must
 * answer something other than 404. Three accounts: an ordinary user, an administrator, and a user whose
 * role is a custom one. A link is checked with a plain request, so no page is rendered twice.
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/internal-links-crawl.spec.ts
 */
test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

const PAGE_TIMEOUT_MS = 150_000;
const SIDEBAR_LINKS = 'aside nav a[href^="/"]';
const CONTENT_LINKS = '#main-content a[href^="/"]';
/** Enough for a custom role to open the admin screens that list roles and plans. */
const CUSTOM_ROLE_PERMISSIONS = ['CHAT_USE', 'ADMIN_PERMISSIONS_MANAGE', 'ADMIN_PLANS_MANAGE'];

let stack: LocalStack;
let member: CreatedUser;
let operator: CreatedUser;
let custom: CreatedUser;

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(300_000);
  stack = await openLocalStack();
  member = await stack.createUser('links');
  operator = await stack.createUser('linksadmin', { isAdmin: true });
  const roleId = await stack.createRole('links', CUSTOM_ROLE_PERMISSIONS);
  custom = await stack.createUser('linkscustom', { roleId });
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

async function hrefsOf(page: Page, selector: string): Promise<string[]> {
  return page.$$eval(selector, (anchors) =>
    anchors
      .map((anchor) => anchor.getAttribute('href') ?? '')
      .filter((href) => href.startsWith('/') && !href.startsWith('//')),
  );
}

/**
 * Opens one page and returns the internal links it draws. A public page the sidebar leads to (`/coding-agent`) is
 * answered for, not walked: only pages inside the portal shell have their content links collected.
 */
async function linksOnPage(page: Page, path: string, selector: string): Promise<string[]> {
  await page.goto(path, { timeout: PAGE_TIMEOUT_MS });
  await expect(page.locator('#main-content > :not(script)').first()).toBeVisible({
    timeout: 90_000,
  });
  await settle(page);
  const inPortal = (await page.locator('aside nav').count()) > 0;
  return selector === SIDEBAR_LINKS || inPortal ? hrefsOf(page, selector) : [];
}

async function brokenAmong(context: BrowserContext, hrefs: Set<string>): Promise<string[]> {
  const broken: string[] = [];
  for (const href of hrefs) {
    const answer = await context.request.get(href, { failOnStatusCode: false, maxRedirects: 5 });
    if (answer.status() === 404) {
      broken.push(href);
    }
  }
  return broken;
}

async function crawl(browser: Parameters<typeof openSignedInContext>[0], who: CreatedUser) {
  const context = await openSignedInContext(browser, who);
  const page = await context.newPage();
  const sidebar = new Set(await linksOnPage(page, '/en/chat', SIDEBAR_LINKS));
  const found = new Set(sidebar);
  for (const href of sidebar) {
    for (const link of await linksOnPage(page, href, CONTENT_LINKS)) {
      found.add(link.split('#')[0] ?? link);
    }
  }
  const broken = await brokenAmong(context, found);
  await context.close();
  return { count: found.size, broken };
}

for (const [label, who] of [
  ['an ordinary user', (): CreatedUser => member],
  ['an administrator', (): CreatedUser => operator],
  ['a user with a custom role', (): CreatedUser => custom],
] as const) {
  test(`${label}: no sidebar or page link answers 404`, async ({ browser }) => {
    test.setTimeout(1_200_000);
    const { count, broken } = await crawl(browser, who());
    console.log(`${label}: ${String(count)} links checked`);
    expect(count).toBeGreaterThan(5);
    expect(broken).toEqual([]);
  });
}
