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
import { settle } from './helpers/settle';

/**
 * The administrator screens of product-feature access (ADR-242): the plan editor's feature fields,
 * the role editor, and the access sections of Admin Live and Admin Highlight with the YouTube setup.
 *
 * It saves ONLY to a throw-away plan and a throw-away role. No platform policy, YouTube app or
 * other shared setting is written.
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/admin-feature-screens.spec.ts
 */
test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

const PHONE = { width: 390, height: 844 };

let stack: LocalStack;
/** A throw-away administrator: the shared one has its own interface language. */
let operator: Session;
let planId: string;
let roleId: string;

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(240_000);
  stack = await openLocalStack();
  planId = await stack.createPlan('admin');
  roleId = await stack.createRole('editor', ['CHAT_USE']);
  operator = await stack.createUser('operator', { isAdmin: true });
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

async function open(context: BrowserContext, path: string, ready: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`/en${path}`, { timeout: 150_000 });
  await expect(page.locator(ready).first()).toBeVisible({ timeout: 90_000 });
  await settle(page);
  return page;
}

async function chooseState(page: Page, triggerId: string, option: RegExp): Promise<void> {
  await page.locator(`[id="${triggerId}"]`).click();
  await page.getByRole('option', { name: option }).click();
}

test('plan editor: the three feature states and both Thread allowances save', async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const context = await openSignedInContext(browser, operator);
  const page = await open(
    context,
    `/admin/plans/${planId}/edit`,
    '[data-testid="plan-feature-access"]',
  );
  const section = page.getByTestId('plan-feature-access');
  await expect(section.getByRole('combobox')).toHaveCount(3);
  await expect(section.getByRole('spinbutton')).toHaveCount(2);
  await expectNoAxeViolations(
    page,
    'plan editor feature fields',
    '[data-testid="plan-feature-access"]',
  );
  await expectNoAxeViolations(page, 'plan editor page');

  await chooseState(page, 'plan-feature-LIVE_VIDEOS', /^locked/i);
  await chooseState(page, 'plan-feature-HIGHLIGHTS', /^hidden/i);
  await section.locator('#plan-max-thread-generations-month-unlimited').click();
  await section.locator('#plan-max-thread-generations-month').fill('3');
  await page.locator('form button[type="submit"]').click();

  await expect
    .poll(
      async () => {
        const stored = await stack.call(stack.admin.accessToken, 'GET', `/admin/plans/${planId}`);
        return {
          featureAccess: stored.data?.['featureAccess'],
          perMonth: stored.data?.['maxThreadGenerationsPerMonth'],
        };
      },
      { timeout: 30_000 },
    )
    .toEqual({
      featureAccess: { LIVE_VIDEOS: 'LOCKED', HIGHLIGHTS: 'HIDDEN', THREAD_GENERATION: 'ENABLED' },
      perMonth: 3,
    });

  await page.setViewportSize(PHONE);
  await page.goto(`/en/admin/plans/${planId}/edit`);
  await expect(page.getByTestId('plan-feature-access')).toBeVisible({ timeout: 60_000 });
  await expectNoHorizontalOverflow(page);
  await context.close();
});

test('role editor: product-feature permissions, Copy from User and save', async ({ browser }) => {
  test.setTimeout(420_000);
  const context = await openSignedInContext(browser, operator);
  const page = await open(context, `/admin/roles/${roleId}`, 'main code');
  await expect(page.getByRole('checkbox', { name: 'LIVE_USE', exact: true })).not.toBeChecked();
  await expectNoAxeViolations(page, 'role editor');

  await page.getByRole('checkbox', { name: 'LIVE_USE', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(
      async () => {
        const stored = await stack.call(stack.admin.accessToken, 'GET', `/admin/roles/${roleId}`);
        return [...((stored.data?.['permissions'] as string[] | undefined) ?? [])].sort();
      },
      { timeout: 30_000 },
    )
    .toEqual(['CHAT_USE', 'LIVE_USE']);

  await page.getByRole('button', { name: /copy from user/i }).click();
  await expect(page.getByRole('checkbox', { name: 'HIGHLIGHTS_USE', exact: true })).toBeChecked();

  await page.setViewportSize(PHONE);
  await expectNoHorizontalOverflow(page);
  await context.close();
});

test('Admin Live: access by plan saves one plan; access by role lists the role', async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const context = await openSignedInContext(browser, operator);
  const slug = `qa-screens-admin-${stack.tag}`;
  const page = await open(context, '/admin/live', `[data-testid="admin-plan-access-row-${slug}"]`);
  await expect(page.getByTestId('admin-role-access')).toContainText(
    `qa-screens editor ${stack.tag}`,
  );

  const row = page.getByTestId(`admin-plan-access-row-${slug}`);
  const save = row.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await chooseState(page, `admin-plan-access-${slug}`, /^hidden/i);
  await save.click();
  await expect
    .poll(
      async () => {
        const stored = await stack.call(stack.admin.accessToken, 'GET', `/admin/plans/${planId}`);
        return (stored.data?.['featureAccess'] as Record<string, string> | undefined)?.[
          'LIVE_VIDEOS'
        ];
      },
      { timeout: 30_000 },
    )
    .toBe('HIDDEN');
  await expect(save).toBeDisabled();

  await expectNoAxeViolations(page, '/admin/live');
  await page.setViewportSize(PHONE);
  await expectNoHorizontalOverflow(page);
  await context.close();
});

test('new highlight wizard: the first step an administrator sees is accessible', async ({
  browser,
}) => {
  // Throw-away plans carry no Highlight policy row, so only an administrator reaches the form
  // without writing to the shared policy.
  test.setTimeout(420_000);
  const config = await stack.call(operator.accessToken, 'GET', '/highlights/config');
  test.skip(
    config.data?.['featureAvailable'] === false,
    'Highlight Studio is switched off on this stack, so the wizard is not offered to anyone',
  );
  const context = await openSignedInContext(browser, operator);
  const page = await open(context, '/highlights/new', '#highlight-url');
  await expect(page.getByRole('list', { name: /steps/i }).getByRole('listitem')).toHaveCount(4);
  await expectNoAxeViolations(page, '/highlights/new wizard');
  await page.setViewportSize(PHONE);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, '/highlights/new wizard (phone)');
  await context.close();
});

test('Admin Highlight: access sections and the YouTube setup screen', async ({ browser }) => {
  test.setTimeout(420_000);
  const context = await openSignedInContext(browser, operator);
  const slug = `qa-screens-admin-${stack.tag}`;
  const page = await open(
    context,
    '/admin/highlights',
    `[data-testid="admin-plan-access-row-${slug}"]`,
  );
  await expect(page.getByTestId('admin-role-access')).toBeVisible();

  const setup = page.getByTestId('admin-youtube-setup');
  await expect(setup).toBeVisible();
  await expect(setup.getByTestId('admin-youtube-state')).toBeVisible({ timeout: 60_000 });
  await expect(setup.locator('ol > li')).toHaveCount(6);
  await expect(setup.locator('code')).toContainText('/highlights/youtube/callback');
  // The secret is write-only: the box is empty whether or not one is stored.
  await expect(setup.locator('#youtube-client-secret')).toHaveValue('');
  await expect(setup.locator('#youtube-client-secret')).toHaveAttribute('type', 'password');
  await expect(setup.getByRole('switch')).toHaveAccessibleName(/.+/);
  await expectNoAxeViolations(page, 'YouTube setup', '[data-testid="admin-youtube-setup"]');

  await expectNoAxeViolations(page, '/admin/highlights');
  await page.setViewportSize(PHONE);
  await expectNoHorizontalOverflow(page);
  await context.close();
});
