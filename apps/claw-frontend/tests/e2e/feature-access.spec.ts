import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { expectNoAxeViolations } from './helpers/axe';
import {
  NO_STACK_CREDENTIALS,
  canRunOnStack,
  openLocalStack,
  openSignedInContext,
  type LocalStack,
  type Session,
} from './helpers/local-stack';
import { expectNoHorizontalOverflow } from './helpers/responsive';
import { settle, waitForEntitlements } from './helpers/settle';

/**
 * Product-feature access (ADR-242) as four accounts see it, across the navigation and the pages of
 * Live & Videos, Highlight Studio and Threads: included, locked by the plan, hidden by the plan,
 * and denied by the role. Each account is thrown away afterwards; no shared setting is changed.
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/feature-access.spec.ts
 */
test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

const PHONE = { width: 390, height: 844 };
const ROLE_REASON = 'Your account role does not include it.';
const PLAN_HIDDEN_REASON = 'It is not available on your plan.';
const PLATFORM_REASON = 'It is switched off right now.';

let stack: LocalStack;
let included: Session;
let locked: Session;
let hidden: Session;
let denied: Session;
/** A platform switch that is off hides a feature from everyone but an administrator. */
const platformClosed = new Set<'live' | 'highlights'>();

function everyFeature(state: string): Record<string, string> {
  return { LIVE_VIDEOS: state, HIGHLIGHTS: state, THREAD_GENERATION: state };
}

async function readPlatformSwitch(session: Session, name: 'live' | 'highlights'): Promise<void> {
  const answer = await stack.call(session.accessToken, 'GET', `/${name}/config`);
  expect(answer.status, `GET /${name}/config`).toBe(200);
  if (answer.data?.['featureAvailable'] === false) {
    platformClosed.add(name);
  }
}

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(300_000);
  stack = await openLocalStack();
  const enabledPlan = await stack.createPlan('on', { featureAccess: everyFeature('ENABLED') });
  const lockedPlan = await stack.createPlan('lock', { featureAccess: everyFeature('LOCKED') });
  const hiddenPlan = await stack.createPlan('hide', { featureAccess: everyFeature('HIDDEN') });
  // Everything but the three product permissions.
  const noFeatures = await stack.createRole('nofeatures', [
    'CHAT_USE',
    'VIEW_DASHBOARD',
    'THREAD_PUBLICATIONS_READ',
  ]);
  included = await stack.createUser('included', { planId: enabledPlan });
  locked = await stack.createUser('locked', { planId: lockedPlan });
  hidden = await stack.createUser('hidden', { planId: hiddenPlan });
  denied = await stack.createUser('denied', { planId: enabledPlan, roleId: noFeatures });
  await readPlatformSwitch(included, 'live');
  await readPlatformSwitch(included, 'highlights');
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

async function open(
  context: BrowserContext,
  path: string,
  ready: string,
  colorScheme: 'light' | 'dark' = 'light',
): Promise<Page> {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme });
  const entitlements = waitForEntitlements(page);
  await page.goto(`/en${path}`, { timeout: 150_000 });
  // Nothing may be called "absent" before the account's access is known.
  await entitlements;
  await expect(page.locator(ready).first()).toBeVisible({ timeout: 90_000 });
  await settle(page);
  return page;
}

function navLink(page: Page, route: string) {
  return page.locator(`aside nav a[href="${route}"], aside nav a[href="/en${route}"]`);
}

/** The navigation is drawn only once access is known, so the Threads entry is the ready signal. */
async function expectNavigationReady(page: Page): Promise<void> {
  await expect(navLink(page, '/threads')).toHaveCount(1);
}

test.describe('an account whose plan includes the features', () => {
  test.setTimeout(420_000);

  test('navigation lists them unlocked and every page offers new work', async ({ browser }) => {
    test.skip(platformClosed.size > 0, `platform switched off: ${[...platformClosed].join(', ')}`);
    const context = await openSignedInContext(browser, included);

    const live = await open(context, '/live', '#live-url');
    await expectNavigationReady(live);
    for (const route of ['/live', '/highlights']) {
      await expect(navLink(live, route)).toBeVisible();
      await expect(navLink(live, route).locator('.lucide-lock')).toHaveCount(0);
    }
    await expectNoAxeViolations(live, '/live (included)');

    const threads = await open(context, '/threads', '[data-tour="threads-create"]');
    await expect(threads.getByTestId('feature-create-locked')).toHaveCount(0);
    await expectNoAxeViolations(threads, '/threads (included)');
    const createButton = threads.locator('[data-tour="threads-create"]');
    await createButton.focus();
    await threads.keyboard.press('Enter');
    await expect(threads.getByRole('dialog')).toBeVisible();
    await settle(threads);
    await expectNoAxeViolations(threads, '/threads create dialog', '[role="dialog"]');
    await threads.keyboard.press('Escape');
    await expect(threads.getByRole('dialog')).toHaveCount(0);
    await expect(createButton).toBeFocused();

    const highlights = await open(context, '/highlights', 'main h1');
    await expect(highlights.getByTestId('feature-unavailable')).toHaveCount(0);
    await expect(highlights.getByTestId('feature-locked')).toHaveCount(0);
    await expectNoAxeViolations(highlights, '/highlights (included)');

    const create = await open(context, '/highlights/new', 'main h1');
    await expect(create.getByTestId('feature-unavailable')).toHaveCount(0);
    await expect(create.getByTestId('feature-locked')).toHaveCount(0);
    await expectNoAxeViolations(create, '/highlights/new (included)');
    await context.close();
  });
});

test.describe('an account whose plan locks the features', () => {
  test.setTimeout(420_000);

  test('navigation marks the lock and pages offer the upgrade, not new work', async ({
    browser,
  }) => {
    test.skip(platformClosed.size > 0, `platform switched off: ${[...platformClosed].join(', ')}`);
    const context = await openSignedInContext(browser, locked);

    const live = await open(context, '/live', '[data-testid="feature-locked"]');
    await expectNavigationReady(live);
    for (const route of ['/live', '/highlights']) {
      await expect(navLink(live, route)).toBeVisible();
      await expect(navLink(live, route).locator('.lucide-lock')).toHaveCount(1);
      await expect(navLink(live, route)).toHaveAccessibleName(/locked on your plan/i);
    }
    await expect(live.locator('#live-url')).toHaveCount(0);
    await expectNoAxeViolations(live, '/live (locked)');

    const highlights = await open(context, '/highlights', '[data-testid="feature-locked"]');
    await expect(highlights.locator('main a[href$="/highlights/new"]')).toHaveCount(0);
    await expectNoAxeViolations(highlights, '/highlights (locked)');

    const create = await open(context, '/highlights/new', '[data-testid="feature-locked"]');
    await expect(create.locator('#highlight-url')).toHaveCount(0);
    await expectNoAxeViolations(create, '/highlights/new (locked)');
    await context.close();
  });

  test('the locked Thread button opens the upgrade dialog from the keyboard', async ({
    browser,
  }) => {
    const context = await openSignedInContext(browser, locked);
    const threads = await open(context, '/threads', '[data-testid="feature-create-locked"]');
    await expect(threads.locator('[data-tour="threads-create"]')).toHaveCount(0);
    const button = threads.getByTestId('feature-create-locked');
    await button.focus();
    await threads.keyboard.press('Enter');
    const dialog = threads.getByTestId('feature-upgrade-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('a[href$="/plan"]')).toBeVisible();
    await expectNoAxeViolations(threads, '/threads upgrade dialog', '[role="dialog"]');
    await threads.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await context.close();
  });

  test('dark theme: the locked notices keep AA contrast', async ({ browser }) => {
    const context = await openSignedInContext(browser, locked);
    // A feature whose platform switch is off is hidden, not locked: those pages are left out.
    const paths = ['/live', '/highlights', '/threads'].filter(
      (path) => !(platformClosed as Set<string>).has(path.slice(1)),
    );
    for (const path of paths) {
      const ready = path === '/threads' ? 'main h1' : '[data-testid="feature-locked"]';
      const page = await open(context, path, ready, 'dark');
      await expect(page.locator('html')).toHaveClass(/(^|\s)dark(\s|$)/);
      await expectNoAxeViolations(page, `${path} (locked, dark)`);
      await page.close();
    }
    await context.close();
  });

  test('390px: the drawer carries the same lock and nothing scrolls sideways', async ({
    browser,
  }) => {
    test.skip(platformClosed.size > 0, `platform switched off: ${[...platformClosed].join(', ')}`);
    const context = await openSignedInContext(browser, locked, PHONE);
    const live = await open(context, '/live', '[data-testid="feature-locked"]');
    await expectNoHorizontalOverflow(live);
    await live.getByRole('navigation').getByRole('button').last().click();
    await expect(navLink(live, '/live')).toBeVisible();
    await expect(navLink(live, '/live').locator('.lucide-lock')).toHaveCount(1);
    await expectNoAxeViolations(live, 'mobile drawer (locked)', 'aside');
    await context.close();
  });
});

test.describe('accounts that may not use the features', () => {
  test.setTimeout(420_000);

  for (const persona of ['plan hides them', 'role denies them'] as const) {
    test(`${persona}: no entry, no new work, pages say why`, async ({ browser }) => {
      const byRole = persona === 'role denies them';
      const context = await openSignedInContext(browser, byRole ? denied : hidden);
      const reason = byRole ? ROLE_REASON : PLAN_HIDDEN_REASON;

      for (const [path, platform] of [
        ['/live', 'live'],
        ['/highlights', 'highlights'],
        ['/highlights/new', 'highlights'],
      ] as const) {
        const page = await open(context, path, '[data-testid="feature-unavailable"]');
        await expect(page.getByTestId('feature-unavailable')).toContainText(
          platformClosed.has(platform) ? PLATFORM_REASON : reason,
        );
        await expectNavigationReady(page);
        await expect(navLink(page, '/live')).toHaveCount(0);
        await expect(navLink(page, '/highlights')).toHaveCount(0);
        await expect(page.locator('#live-url, #highlight-url')).toHaveCount(0);
        await expectNoAxeViolations(page, `${path} (${persona})`);
        await page.close();
      }

      const threads = await open(context, '/threads', 'main h1');
      await expect(threads.locator('[data-tour="threads-create"]')).toHaveCount(0);
      await expect(threads.getByTestId('feature-create-locked')).toHaveCount(0);
      await expectNoAxeViolations(threads, `/threads (${persona})`);
      await context.close();
    });
  }

  test('390px: the drawer lists neither Live nor Highlights', async ({ browser }) => {
    const context = await openSignedInContext(browser, hidden, PHONE);
    const page = await open(context, '/live', '[data-testid="feature-unavailable"]');
    await expectNoHorizontalOverflow(page);
    await page.getByRole('navigation').getByRole('button').last().click();
    await expect(navLink(page, '/threads')).toBeVisible();
    await expect(navLink(page, '/live')).toHaveCount(0);
    await expect(navLink(page, '/highlights')).toHaveCount(0);
    await context.close();
  });
});
