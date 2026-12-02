import { expect, test, type BrowserContext, type Page } from '@playwright/test';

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
 * The in-app Highlight limits block (ADR-256) in a real browser, English and Arabic, on a desktop
 * and a 390px phone. live-service answers are STUBBED by route interception (its `/highlights/*`
 * routes need a running live-service with the public plans route); everything else is the real
 * stack: sign-in, entitlements, the pricing catalog the table takes plan names from.
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/highlight-plan-limits.spec.ts
 */
test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
] as const;
const LIMITS = {
  maxSourceSeconds: 4500,
  maxClips: 20,
  maxOutputHeight: 1080,
  concurrentJobs: 1,
  jobsPerDay: 6,
  jobsPerMonth: 40,
  jobsUsedThisMonth: 7,
  minClipMs: 15000,
  maxClipMs: 180000,
  defaultClipMinMs: 20000,
  defaultClipMaxMs: 60000,
  minModels: 3,
  maxModels: 5,
  minVisionModels: 0,
  userNoteMaxChars: 500,
};
const PLANS = ['free', 'starter', 'plus', 'pro', 'team', 'scale'].map((slug, index) => ({
  slug,
  enabled: true,
  jobsPerMonth: slug === 'scale' ? null : [10, 20, 40, 80, 150][index],
  jobsPerDay: 3 + index,
  maxSourceSeconds: [1800, 3600, 4500, 7200, 14400, 14400][index],
  maxClips: [10, 15, 20, 30, 40, 60][index],
  maxOutputHeight: index === 0 ? 720 : 1080,
  concurrentJobs: 1,
}));

let stack: LocalStack;
let member: CreatedUser;
let arabicMember: CreatedUser;
let planSlug: string;
const screenshots = process.env['PLAN_LIMITS_SHOTS'];

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(240_000);
  stack = await openLocalStack();
  const planId = await stack.createPlan('hl', { featureAccess: { HIGHLIGHTS: 'ENABLED' } });
  member = await stack.createUser('hlplans', { planId });
  // A signed-in page takes the account's own language, so the Arabic check needs an Arabic account.
  arabicMember = await stack.createUser('hlplansar', { planId });
  const saved = await stack.call(arabicMember.accessToken, 'PATCH', '/users/me/preferences', {
    languagePreference: 'AR',
  });
  expect(saved.status).toBe(200);
  const me = await stack.call(member.accessToken, 'GET', '/auth/me/entitlements');
  planSlug = String((me.data?.['plan'] as { slug?: string } | undefined)?.slug ?? '');
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

async function stubLiveService(context: BrowserContext): Promise<void> {
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await context.route('**/api/v1/highlights/config', (route) =>
    route.fulfill(
      json({
        featureAvailable: true,
        planAllowed: true,
        accessAllowed: true,
        reason: null,
        refusal: null,
        policyVersion: 9,
        limits: LIMITS,
        categoryPacks: [],
        languages: ['en', 'ar'],
        rightsVersion: 'highlight-rights-v1',
        youtubeUpload: 'NOT_CONFIGURED',
        defaultApprovedMaxMicroUsd: 50000000,
        maxApprovedMaxMicroUsd: 100000000,
      }),
    ),
  );
  await context.route('**/api/v1/highlights/plans', (route) =>
    route.fulfill(
      json({
        policyVersion: 9,
        // The caller's own plan slug is added so the "Your plan" mark can be seen.
        plans: [...PLANS, ...(planSlug === '' ? [] : [{ ...PLANS[2], slug: planSlug }])],
      }),
    ),
  );
  await context.route('**/api/v1/highlights/jobs**', (route) =>
    route.fulfill(json({ items: [], nextCursor: null })),
  );
  await context.route('**/api/v1/highlights/youtube/accounts', (route) =>
    route.fulfill(json({ availability: 'NOT_CONFIGURED', items: [] })),
  );
}

async function open(context: BrowserContext, path: string, locale: string): Promise<Page> {
  const page = await context.newPage();
  const entitlements = waitForEntitlements(page);
  await page.goto(`/${locale}${path}`, { timeout: 150_000 });
  await entitlements;
  await expect(page.getByTestId('highlight-plan-limits')).toBeVisible({ timeout: 90_000 });
  await settle(page);
  return page;
}

for (const locale of ['en', 'ar']) {
  for (const viewport of VIEWPORTS) {
    test(`${locale} ${viewport.name}: limits block and plans compared, no overflow, no raw keys`, async ({
      browser,
    }) => {
      test.setTimeout(300_000);
      const context = await openSignedInContext(
        browser,
        locale === 'ar'
          ? {
              ...arabicMember,
              user: { ...arabicMember.user, languagePreference: 'AR' } as typeof member.user,
            }
          : member,
      );
      await stubLiveService(context);
      for (const path of ['/highlights', '/highlights/new']) {
        const page = await open(context, path, locale);
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        const block = page.getByTestId('highlight-plan-limits');
        await expect(page.getByTestId('highlight-limit-jobs-used')).toContainText(/7/u);
        await block.getByRole('button', { expanded: false }).click();
        const table = page.getByTestId('highlight-plans-table');
        await expect(table).toBeVisible();
        await expect(table.locator('tbody tr')).toHaveCount(planSlug === '' ? 6 : 7);
        await expect(table.locator('tr[aria-current="true"]')).toHaveCount(planSlug === '' ? 0 : 1);
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
        await expect(page.locator('body')).not.toContainText(/highlightPlans\./u);
        await expectNoHorizontalOverflow(page);
        await expectNoAxeViolations(
          page,
          `${locale} ${viewport.name} ${path}`,
          '[data-testid="highlight-plan-limits"]',
        );
        if (screenshots !== undefined) {
          await block.screenshot({
            path: `${screenshots}/inapp-${locale}-${viewport.name}-${path.split('/').pop()}.png`,
          });
        }
        await page.close();
      }
      await context.close();
    });
  }
}
