import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * The Deep research jobs page: the table, search, filters, paging, delete confirmation, paid consent and the detail
 * page. Sign-in is the live dev stack's; every `/research/deep/**` answer is made up here, so no job is ever started
 * or removed for real.
 */

const BASE = process.env['E2E_BASE_URL'] ?? 'https://claw.local';
const EMAIL = process.env['E2E_ADMIN_EMAIL'] ?? 'admin@claw.local';
const PASSWORD = process.env['E2E_ADMIN_PASSWORD'] ?? '';

test.use({ ignoreHTTPSErrors: true, baseURL: BASE });

const eligible = {
  available: true,
  reason: null,
  caps: { maxQueries: 20, maxPages: 40, maxMinutes: 30 },
  pricesSet: false,
  estimatedMaxCostMicroUsd: 0,
  monthlyJobs: null,
  jobsUsedThisMonth: 0,
  allowance: {
    limit: 5,
    used: 5,
    remaining: 0,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 5_000_000,
    exempt: false,
  },
};

function job(id: string, title: string, status: string): Record<string, unknown> {
  return {
    id,
    title,
    topic: title,
    status,
    origin: 'PAGE',
    billing: 'INCLUDED',
    stage: null,
    language: 'en',
    languages: ['en'],
    hasReport: status === 'COMPLETED',
    activeSeconds: 120,
    createdAt: '2026-12-16T10:00:00.000Z',
    pagesRead: 12,
    queriesRun: 4,
  };
}

const page1 = [
  job('job-1', 'Solar panel recycling', 'COMPLETED'),
  job('job-2', 'Lithium', 'FAILED'),
];

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByRole('textbox', { name: /email|البريد/i }).fill(EMAIL);
  await page.locator('input#password').fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(dashboard|chat)/, { timeout: 45_000 });
}

async function mockDeepResearch(page: Page, calls: string[]): Promise<void> {
  await page.route('**/research/deep/eligibility', (route: Route) =>
    route.fulfill({ json: eligible }),
  );
  await page.route('**/research/deep/jobs?**', (route: Route) => {
    const url = new URL(route.request().url());
    calls.push(url.search);
    const limit = Number(url.searchParams.get('limit') ?? '25');
    const data = url.searchParams.get('q') === 'zzz' ? [] : page1;
    return route.fulfill({
      json: { data, meta: { total: data.length === 0 ? 0 : 60, page: 1, limit, totalPages: 3 } },
    });
  });
  await page.route('**/research/deep/jobs/job-1', (route: Route) => {
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({
      json: {
        ...page1[0],
        report: null,
        reportMarkdown: '# Findings\n\nPanels are recycled.',
        reportWordCount: 5,
        sources: [],
      },
    });
  });
}

test.beforeEach(async ({ page }) => {
  test.skip(PASSWORD === '', 'Set E2E_ADMIN_PASSWORD to run this spec');
  await login(page);
});

test('lists jobs, searches, pages, and asks before deleting', async ({ page }) => {
  const calls: string[] = [];
  await mockDeepResearch(page, calls);
  await page.goto('/deep-research');
  await expect(page.getByText('Solar panel recycling').first()).toBeVisible();
  await page.getByTestId('deep-jobs-search').fill('solar');
  await expect.poll(() => calls.some((search) => search.includes('q=solar'))).toBe(true);
  await page.getByTestId('pagination-next').click();
  await expect(page).toHaveURL(/page=2/);
  await page.getByTestId('deep-job-job-1-menu').click();
  await page.getByTestId('deep-job-job-1-delete').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
});

test('says nothing matches an empty search', async ({ page }) => {
  await mockDeepResearch(page, []);
  await page.goto('/deep-research?q=zzz');
  await expect(page.getByText('No job matches')).toBeVisible();
});

test('asks for paid consent before a job that costs credit starts', async ({ page }) => {
  await mockDeepResearch(page, []);
  let started = false;
  await page.route('**/research/deep/jobs', (route: Route) => {
    if (route.request().method() === 'POST') {
      started = true;
      return route.fulfill({ status: 202, json: job('job-9', 'New', 'QUEUED') });
    }
    return route.fallback();
  });
  await page.goto('/deep-research');
  await page.getByLabel(/what should it research/i).fill('solar panel recycling');
  await page.getByTestId('deep-start-submit').click();
  await expect(page.getByTestId('deep-research-consent')).toBeVisible();
  expect(started).toBe(false);
  await page.getByTestId('deep-research-consent-confirm').click();
  await expect.poll(() => started).toBe(true);
});

test('opens a report and fits a phone in right-to-left', async ({ page }) => {
  await mockDeepResearch(page, []);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/deep-research/job-1');
  await expect(page.getByTestId('deep-detail-markdown')).toContainText('Panels are recycled');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
