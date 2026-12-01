import { expect, test, type Frame, type Page } from '@playwright/test';

import { expectNoAxeViolations } from './helpers/axe';
import {
  NO_STACK_CREDENTIALS,
  canRunOnStack,
  openLocalStack,
  openSignedInContext,
  type CreatedUser,
  type LocalStack,
} from './helpers/local-stack';
import { expectNoHorizontalOverflow } from './helpers/responsive';
import { settle, waitForEntitlements } from './helpers/settle';

/**
 * The portal route gate on the `/<language>/` addresses a browser really has: an ordinary user is
 * refused the pages the role lacks, is never offered one, and always has a way back; an
 * administrator is unaffected.
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/route-gate.spec.ts
 */
test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

const PHONE = { width: 390, height: 844 };
const PAGE_TIMEOUT_MS = 150_000;
/** Long enough for a redirect loop to show itself after a page has settled. */
const QUIET_MS = 3_000;
/** Pages the ordinary USER role lacks, and a mark of the content each one would draw. */
const REFUSED = [
  '/en/dashboard',
  '/ar/dashboard',
  '/en/connectors',
  '/de/routing/playground',
  '/en/models/local-frontier',
  '/en/agent/terminal',
  '/en/research/governance',
  '/en/admin',
  '/en/logs',
];
const MEANT_FOR_USERS = [
  '/en/chat',
  '/en/files',
  '/en/threads',
  '/en/board',
  '/en/live',
  '/en/highlights',
  '/en/plan',
  '/en/billing',
  '/en/usage',
  '/en/settings',
  '/en/profile',
  '/en/workspace',
  '/en/agent',
  '/en/plugins',
];

let stack: LocalStack;
let member: CreatedUser;
let operator: CreatedUser;

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(240_000);
  stack = await openLocalStack();
  member = await stack.createUser('gate');
  operator = await stack.createUser('gateadmin', { isAdmin: true });
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

const wayBack = (page: Page) =>
  page.locator('#main-content a[href="/chat"], #main-content a[href="/dashboard"]');
const accessDeniedTitle = (page: Page) =>
  page.locator('#main-content h2', { hasText: /Access denied|تم رفض|Zugriff verweigert/ });

/** An address without its language, query or fragment. */
const pageOf = (url: string): string => new URL(url).pathname.replace(/^\/[a-z]{2}(?=\/)/u, '');

/** Records every page header that ever reaches the screen, so a flash cannot hide. */
async function watchContent(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(globalThis, { seenPortalContent: seen });
    new MutationObserver(() => {
      const node = document.querySelector(
        '#main-content [data-tour="page-header"], #main-content [data-tour="dashboard-stats"]',
      );
      if (node !== null) {
        seen.push(node.getAttribute('data-tour') ?? '');
      }
    }).observe(document, { childList: true, subtree: true });
  });
}

const planOffer = (page: Page) => page.getByTestId('route-plan-locked');

/** Either refusal: the role one, or the plan's upgrade offer. */
async function isRefused(page: Page): Promise<boolean> {
  return (await accessDeniedTitle(page).count()) + (await planOffer(page).count()) > 0;
}

const seenContent = (page: Page): Promise<string[]> =>
  page.evaluate(() => (globalThis as unknown as { seenPortalContent: string[] }).seenPortalContent);

/** Opens a portal page and waits until the gate has decided. */
async function open(page: Page, path: string): Promise<void> {
  const answered = waitForEntitlements(page);
  await page.goto(path, { timeout: PAGE_TIMEOUT_MS });
  await answered;
  await expect(page.locator('#main-content > *').first()).toBeVisible({ timeout: 90_000 });
  await settle(page);
}

test('an ordinary user: refused pages never draw their content, never redirect', async ({
  browser,
}) => {
  test.setTimeout(900_000);
  const context = await openSignedInContext(browser, member);
  const page = await context.newPage();
  await watchContent(page);

  for (const path of REFUSED) {
    const visited: string[] = [];
    const record = (frame: Frame): void => {
      if (frame === page.mainFrame()) {
        visited.push(frame.url());
      }
    };
    page.on('framenavigated', record);
    await open(page, path);
    await expect(accessDeniedTitle(page), path).toBeVisible();
    const back = wayBack(page);
    await expect(back, path).toHaveCount(1);
    await expect(back, path).toHaveAttribute('href', '/chat');
    expect(await seenContent(page), `${path} drew protected content`).toEqual([]);
    // The portal may rewrite the language to the account's own; the page itself never changes,
    // and then nothing moves any more.
    const settled = visited.length;
    await page.waitForTimeout(QUIET_MS);
    expect(visited.length, `${path} kept navigating`).toBe(settled);
    expect([...new Set(visited.map(pageOf))], path).toEqual([pageOf(`https://x${path}`)]);
    page.off('framenavigated', record);
  }
  // The detector above is not blind: on a page the account may open it does see the content.
  await open(page, '/en/files');
  await expect.poll(async () => (await seenContent(page)).length).toBeGreaterThan(0);
  await open(page, '/en/dashboard');
  await expect(page.getByRole('link', { name: 'Back to Chat' })).toBeVisible();
  await expectNoAxeViolations(page, 'access denied as an ordinary user');
  await page.screenshot({ path: test.info().outputPath('denied-ordinary-user.png') });
  await page.getByRole('link', { name: 'Back to Chat' }).click();
  await expect(page).toHaveURL(/\/chat$/, { timeout: PAGE_TIMEOUT_MS });
  await expect(accessDeniedTitle(page)).toHaveCount(0);
  await context.close();
});

test('an ordinary user: the pages meant for users open', async ({ browser }) => {
  test.setTimeout(900_000);
  const context = await openSignedInContext(browser, member);
  const page = await context.newPage();
  const refused: string[] = [];
  for (const path of MEANT_FOR_USERS) {
    await open(page, path);
    if (await isRefused(page)) {
      refused.push(path);
    }
  }
  expect(refused).toEqual([]);
  await context.close();
});

/** Every address the sidebar offers, with every group opened. */
async function sidebarLinks(page: Page): Promise<string[]> {
  const closed = page.locator('aside nav button[aria-expanded="false"]');
  while ((await closed.count()) > 0) {
    await closed.first().click();
  }
  const hrefs = await page
    .locator('aside nav a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  return [...new Set(hrefs)].filter((href) => href.startsWith('/'));
}

async function walk(page: Page, hrefs: string[]): Promise<string[]> {
  const refused: string[] = [];
  for (const href of hrefs) {
    // The editor extension page is public marketing, outside the portal.
    if (href.endsWith('/coding-agent')) {
      continue;
    }
    await open(page, `/en${href}`);
    if (await isRefused(page)) {
      refused.push(href);
    }
  }
  return refused;
}

test('an ordinary user: no sidebar link leads to a refused page', async ({ browser }) => {
  test.setTimeout(1_500_000);
  const context = await openSignedInContext(browser, member);
  const page = await context.newPage();
  await open(page, '/en/chat');
  const hrefs = await sidebarLinks(page);
  console.log(`sidebar links (ordinary user): ${hrefs.join(' ')}`);

  expect(hrefs).toContain('/chat');
  expect(hrefs).not.toContain('/dashboard');
  expect(await walk(page, hrefs)).toEqual([]);
  await context.close();
});

test('an ordinary user on a phone: no bottom-bar link leads to a refused page', async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const context = await openSignedInContext(browser, member, PHONE);
  const page = await context.newPage();
  await open(page, '/en/chat');
  const hrefs = await page
    .locator('nav:not(aside nav) li > a[href]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  console.log(`bottom-bar links (ordinary user): ${hrefs.join(' ')}`);

  expect(hrefs).toContain('/chat');
  expect(await walk(page, hrefs)).toEqual([]);
  await context.close();

  // A signed-in page takes the account's own language, so the Arabic check needs an Arabic account.
  const reader = await stack.createUser('gatear');
  const saved = await stack.call(reader.accessToken, 'PATCH', '/users/me/preferences', {
    languagePreference: 'AR',
  });
  expect(saved.status).toBe(200);
  const arabic = await openSignedInContext(
    browser,
    { ...reader, user: { ...reader.user, languagePreference: 'AR' } as typeof reader.user },
    PHONE,
  );
  const rtl = await arabic.newPage();
  await open(rtl, '/ar/dashboard');
  await expect(rtl.getByRole('link', { name: 'العودة إلى المحادثة' })).toBeVisible();
  await expect(rtl.locator('html')).toHaveAttribute('dir', 'rtl');
  await expectNoHorizontalOverflow(rtl);
  await rtl.screenshot({ path: test.info().outputPath('denied-phone-arabic.png') });
  await arabic.close();
});

test('a remembered dashboard address lands an ordinary user on Chat', async ({ browser }) => {
  test.setTimeout(420_000);
  const signedIn = await openSignedInContext(browser, member);
  const already = await signedIn.newPage();
  await already.goto('/en/login?returnTo=%2Fen%2Fdashboard', { timeout: PAGE_TIMEOUT_MS });
  await expect(already).toHaveURL(/\/en\/chat$/, { timeout: PAGE_TIMEOUT_MS });
  await signedIn.close();

  const visitor = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await visitor.newPage();
  await page.goto('/en/dashboard', { timeout: PAGE_TIMEOUT_MS });
  await expect(page).toHaveURL(/\/login\?returnTo=/, { timeout: PAGE_TIMEOUT_MS });
  await settle(page);
  await page.getByLabel(/email/i).first().fill(member.credentials.email);
  await page.locator('input[type="password"]').fill(member.credentials.password);
  await page.getByRole('button', { name: /^(sign in|log in|login)$/i }).click();
  await expect(page).toHaveURL(/\/en\/chat$/, { timeout: PAGE_TIMEOUT_MS });
  await visitor.close();
});

/** The plan's refusal: the product's upgrade offer, never "ask an administrator", never the page. */
async function expectPlanOffer(page: Page, path: string, feature: string): Promise<void> {
  await open(page, path);
  await expect(planOffer(page), path).toBeVisible();
  await expect(planOffer(page), path).toContainText(`${feature} is locked on your plan`);
  await expect(planOffer(page), path).toContainText('Your plan does not include it.');
  await expect(
    planOffer(page).getByRole('link', { name: 'See plans and upgrade' }),
    path,
  ).toHaveAttribute('href', '/plan');
  await expect(accessDeniedTitle(page), path).toHaveCount(0);
  await expect(page.locator('#main-content'), path).not.toContainText('administrator');
  expect(await seenContent(page), `${path} drew protected content`).toEqual([]);
}

test('a Free user is offered an upgrade, not an administrator, for what the plan lacks', async ({
  browser,
}) => {
  test.setTimeout(900_000);
  const plans = await stack.call(stack.admin.accessToken, 'GET', '/admin/plans');
  const free = (plans.list as Record<string, unknown>[]).find((plan) => plan['slug'] === 'free');
  expect(free, 'the Free plan').toBeDefined();
  const freeUser = await stack.createUser('gatefree', { planId: String(free?.['id']) });
  const context = await openSignedInContext(browser, freeUser);
  const page = await context.newPage();
  await watchContent(page);

  // Two labs the local Free plan does not include (checked against the server's own answer).
  expect([free?.['allowRepairLab'], free?.['allowVerifier']]).toEqual([false, false]);
  await expectPlanOffer(page, '/en/chat/repair', 'Repair Lab');
  await page.screenshot({ path: test.info().outputPath('plan-offer-free-user.png') });
  await expectPlanOffer(page, '/en/chat/verify', 'Verifier');
  await expectNoAxeViolations(page, 'the plan upgrade offer');
  // The role refusal keeps its own message and its way back.
  await open(page, '/en/connectors');
  await expect(accessDeniedTitle(page)).toBeVisible();
  await expect(planOffer(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to Chat' })).toBeVisible();
  await expectPlanOffer(page, '/en/chat/repair', 'Repair Lab');
  await planOffer(page).getByRole('link', { name: 'See plans and upgrade' }).click();
  await expect(page).toHaveURL(/\/plan$/, { timeout: PAGE_TIMEOUT_MS });
  await context.close();
});

test('a plan without Compare and plugins offers the upgrade on a phone, in Arabic too', async ({
  browser,
}) => {
  test.setTimeout(900_000);
  const closed = await stack.createPlan('gateclosed', {
    allowCompareMode: false,
    allowPlugins: false,
  });
  const reader = await stack.createUser('gateclosed', { planId: closed });
  const context = await openSignedInContext(browser, reader, PHONE);
  const page = await context.newPage();
  await watchContent(page);
  await expectPlanOffer(page, '/en/chat/compare', 'Compare Mode');
  await expectPlanOffer(page, '/en/plugins', 'Plugins');
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: test.info().outputPath('plan-offer-plugins-phone.png') });
  await context.close();

  const saved = await stack.call(reader.accessToken, 'PATCH', '/users/me/preferences', {
    languagePreference: 'AR',
  });
  expect(saved.status).toBe(200);
  const arabic = await openSignedInContext(
    browser,
    { ...reader, user: { ...reader.user, languagePreference: 'AR' } as typeof reader.user },
    PHONE,
  );
  const rtl = await arabic.newPage();
  await open(rtl, '/ar/chat/compare');
  await expect(planOffer(rtl)).toBeVisible();
  await expect(planOffer(rtl).locator('a[href="/plan"]')).toBeVisible();
  await expect(rtl.locator('html')).toHaveAttribute('dir', 'rtl');
  await expectNoHorizontalOverflow(rtl);
  await rtl.screenshot({ path: test.info().outputPath('plan-offer-arabic.png') });
  await arabic.close();
});

test('an administrator is unaffected', async ({ browser }) => {
  test.setTimeout(900_000);
  const context = await openSignedInContext(browser, operator);
  const page = await context.newPage();
  for (const path of REFUSED) {
    await open(page, path);
    await expect(accessDeniedTitle(page), path).toHaveCount(0);
  }
  await open(page, '/en/dashboard');
  await expect(page.locator('[data-tour="dashboard-stats"]')).toBeVisible();
  await expect(
    page.locator('[data-tour="dashboard-quick-actions"] a[href="/connectors"]'),
  ).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('dashboard-administrator.png') });
  await context.close();
});

test('changing a preference keeps the pages the account may open', async ({ browser }) => {
  test.setTimeout(600_000);
  const context = await openSignedInContext(browser, member);
  const page = await context.newPage();
  await open(page, '/en/settings');
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('/users/me/preferences') && response.request().method() === 'PATCH',
    { timeout: 60_000 },
  );
  // A choice saves at once; the active one takes no pointer events.
  await page
    .locator('[data-tour="settings-appearance"] button:not(.pointer-events-none)')
    .last()
    .click();
  await saved;
  // Moves inside the app, so the stored profile is not fetched again first.
  await page.locator('aside nav a[href="/files"]').click();
  await expect(page).toHaveURL(/\/files$/, { timeout: PAGE_TIMEOUT_MS });
  await expect(page.locator('#main-content [data-tour="page-header"]')).toBeVisible({
    timeout: 90_000,
  });
  await expect(accessDeniedTitle(page)).toHaveCount(0);
  await context.close();
});
