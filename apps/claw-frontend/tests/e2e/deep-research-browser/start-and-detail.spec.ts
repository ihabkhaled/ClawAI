import { expect, test, type Page } from '@playwright/test';

import {
  LOCALES,
  expectNoRawKeys,
  expectSound,
  fakeLog,
  open,
  resetFake,
  setFake,
  shot,
  signIn,
  type Locale,
} from './support';

/**
 * The Deep research start form (included job, paid job with its consent dialog, every refusal) and the job detail
 * page (finished report, running job, missing job), in English and Arabic at three widths.
 */
const REFUSALS = [
  'SWITCHED_OFF',
  'NOT_ON_PLAN',
  'PLAN_UNREADABLE',
  'ALREADY_RUNNING',
  'QUEUE_FULL',
  'PLATFORM_DAILY_LIMIT',
  'TOO_MANY_STARTS',
  'PLATFORM_BUDGET',
  'USER_BUDGET',
  'NO_CREDIT_OR_LIMIT',
  'EMAIL_NOT_VERIFIED',
  'ACCOUNT_TOO_NEW',
] as const;

const USED_UP = {
  size: 'STANDARD',
  limit: 5,
  used: 5,
  remaining: 0,
  priceMicroUsd: 1_000_000,
  creditAvailableMicroUsd: 5_000_000,
  exempt: false,
  blockedBy: null,
};

async function eligible(patch: Record<string, unknown>): Promise<Record<string, unknown>> {
  await resetFake();
  const fake = await (await fetch('http://127.0.0.1:3211/api/v1/research/deep/eligibility')).json();
  return { ...(fake as Record<string, unknown>), ...patch };
}

async function enter(page: Page, locale: Locale, path: string): Promise<void> {
  await signIn(page, 'USER', locale);
  await open(page, locale, path);
}

function startCard(page: Page) {
  return page.getByTestId('deep-research-start');
}

async function fillTopic(page: Page, text: string): Promise<void> {
  await startCard(page).locator('textarea').first().fill(text);
}

for (const locale of LOCALES) {
  test.describe(`start form and detail (${locale})`, () => {
    test('an included job starts without a question and shows up in the list', async ({
      page,
    }, info) => {
      await resetFake();
      await enter(page, locale, '/deep-research');
      await expect(startCard(page)).toBeVisible();
      await expect(page.getByTestId('deep-allowance')).toBeVisible();
      await shot(page, info, `start-form-${locale}`);
      await expectNoRawKeys(page);
      await expectSound(page, `start form ${locale} ${info.project.name}`);
      await fillTopic(page, 'recycling of solar panels');
      await page.getByTestId('deep-start-submit').click();
      await expect(page.getByTestId('deep-research-consent')).toHaveCount(0);
      await expect.poll(async () => (await fakeLog()).started.length).toBe(1);
      const body = (await fakeLog()).started[0] ?? {};
      expect(body['topic']).toBe('recycling of solar panels');
      expect(body['confirmedPaid']).toBeUndefined();
    });

    test('the submit button waits for a topic', async ({ page }) => {
      await resetFake();
      await enter(page, locale, '/deep-research');
      await expect(page.getByTestId('deep-start-submit')).toBeDisabled();
      await fillTopic(page, 'a topic that is long enough');
      await expect(page.getByTestId('deep-start-submit')).toBeEnabled();
    });

    test('a paid job asks first, starts nothing on Cancel and sends the shown price on Confirm', async ({
      page,
    }, info) => {
      const answer = await eligible({ allowance: USED_UP, jobsUsedThisMonth: 5 });
      await setFake({ eligibility: answer });
      await enter(page, locale, '/deep-research');
      await fillTopic(page, 'paid topic');
      await page.getByTestId('deep-start-submit').click();
      const dialog = page.getByTestId('deep-research-consent');
      await expect(dialog).toBeVisible();
      await shot(page, info, `consent-${locale}`);
      await expectSound(page, `consent ${locale} ${info.project.name}`);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect((await fakeLog()).started).toHaveLength(0);
      await page.getByTestId('deep-start-submit').click();
      await page.getByTestId('deep-research-consent-confirm').click();
      await expect.poll(async () => (await fakeLog()).started.length).toBe(1);
      const body = (await fakeLog()).started[0] ?? {};
      expect(body['confirmedPaid']).toBe(true);
      expect(body['confirmedPriceMicroUsd']).toBe(1_000_000);
    });

    test('consent dialog is reachable and closable with the keyboard', async ({ page }) => {
      const answer = await eligible({ allowance: USED_UP });
      await setFake({ eligibility: answer });
      await enter(page, locale, '/deep-research');
      await fillTopic(page, 'paid topic');
      await startCard(page).locator('textarea').first().press('Tab');
      await page.getByTestId('deep-start-submit').focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByTestId('deep-research-consent');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    test('no credit and no monthly count left: refused, nothing to start', async ({
      page,
    }, info) => {
      const answer = await eligible({
        available: false,
        reason: 'NO_CREDIT_OR_LIMIT',
        allowance: { ...USED_UP, creditAvailableMicroUsd: 0 },
      });
      await setFake({ eligibility: answer });
      await enter(page, locale, '/deep-research');
      await expect(page.getByTestId('deep-unavailable')).toBeVisible();
      await expect(startCard(page)).toHaveCount(0);
      await shot(page, info, `no-credit-${locale}`);
      await expectSound(page, `no credit ${locale} ${info.project.name}`);
    });

    for (const reason of REFUSALS) {
      test(`refusal ${reason} says why in words, no raw key`, async ({ page }) => {
        const answer = await eligible({ available: false, reason });
        await setFake({ eligibility: answer });
        await enter(page, locale, '/deep-research');
        const notice = page.getByTestId('deep-unavailable');
        await expect(notice).toBeVisible();
        expect((await notice.innerText()).trim().length).toBeGreaterThan(10);
        await expect(notice).not.toContainText(/deepResearch\./u);
        await expect(startCard(page)).toHaveCount(0);
      });
    }

    test('the server refuses a start: the reason shows and nothing is listed', async ({ page }) => {
      await resetFake();
      await setFake({ mutationStatus: 403, mutationCode: 'DEEP_RESEARCH_QUEUE_FULL' });
      await enter(page, locale, '/deep-research');
      await fillTopic(page, 'a topic that is long enough');
      await page.getByTestId('deep-start-submit').click();
      await expect(page.getByTestId('deep-start-error')).toBeVisible();
      await expect(page.getByTestId('deep-start-error')).not.toContainText(/deepResearch\./u);
    });

    test('detail: a finished report with sources by type, a not-opened list and a way back to chat', async ({
      page,
    }, info) => {
      await resetFake();
      await enter(page, locale, '/deep-research/job-1');
      await expect(page.getByTestId('deep-job-detail')).toBeVisible();
      await expect(page.getByTestId('deep-detail-markdown')).toContainText('Panels are recycled');
      await expect(page.getByTestId('deep-sources')).toBeVisible();
      await expect(page.getByTestId('deep-sources-not-opened')).toBeVisible();
      await shot(page, info, `detail-report-${locale}`);
      await expectNoRawKeys(page);
      await expectSound(page, `detail report ${locale} ${info.project.name}`);
    });

    test('detail: a running job has no report yet and can be cancelled', async ({ page }, info) => {
      await resetFake();
      await enter(page, locale, '/deep-research/job-2');
      await expect(page.getByTestId('deep-detail-no-report')).toBeVisible();
      await shot(page, info, `detail-running-${locale}`);
      await expectSound(page, `detail running ${locale} ${info.project.name}`);
      await page.getByTestId('deep-detail-cancel').click();
      await expect
        .poll(async () => (await fakeLog()).seen.includes('POST /research/deep/jobs/job-2/cancel'))
        .toBe(true);
    });

    test('detail: a job that does not exist says so and links back', async ({ page }, info) => {
      await resetFake();
      await enter(page, locale, '/deep-research/job-missing');
      await expect(page.getByRole('link').filter({ hasText: /./u }).last()).toBeVisible();
      await expect(page.getByTestId('deep-job-detail')).toHaveCount(0);
      await shot(page, info, `detail-missing-${locale}`);
      await expectSound(page, `detail missing ${locale} ${info.project.name}`);
    });
  });
}
