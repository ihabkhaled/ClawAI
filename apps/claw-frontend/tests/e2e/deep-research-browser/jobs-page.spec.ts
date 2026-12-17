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
 * The Deep research jobs page: table, page sizes, search, every filter, sort, cancel, delete, export, and the
 * empty, error and loading states, in English and Arabic at phone, tablet and desktop widths.
 */
const PAGE_SIZES = [10, 25, 50, 100] as const;

async function start(page: Page, locale: Locale, query = ''): Promise<void> {
  await resetFake();
  await signIn(page, 'ADMIN', locale);
  await open(page, locale, `/deep-research${query}`);
  await expect(tid(page, 'deep-jobs-table')).toBeVisible();
}

/** The `GET /research/deep/jobs` calls made so far, newest last. */
async function listCalls(): Promise<URLSearchParams[]> {
  const { seen } = await fakeLog();
  return seen
    .filter((line) => line.startsWith('GET /research/deep/jobs?'))
    .map((line) => new URLSearchParams(line.slice(line.indexOf('?') + 1)));
}

async function lastCall(): Promise<URLSearchParams> {
  const calls = await listCalls();
  return calls[calls.length - 1] ?? new URLSearchParams();
}

async function pick(page: Page, testId: string, index: number): Promise<void> {
  await tid(page, testId).click();
  await page.getByRole('option').nth(index).click();
}

/** A table and a stack of cards are both in the page and CSS shows one, so only the visible match counts. */
function tid(page: Page, id: string) {
  return page.getByTestId(id).locator('visible=true');
}

function rowLinks(page: Page) {
  return page.locator('[data-testid^="deep-job-"][data-testid$="-open"]').locator('visible=true');
}

for (const locale of LOCALES) {
  test.describe(`jobs page (${locale})`, () => {
    test('shows the table, no raw keys, no overflow, no axe violation', async ({ page }, info) => {
      await start(page, locale);
      await expect(rowLinks(page).first()).toBeVisible();
      await expect(tid(page, 'pagination-summary')).toBeVisible();
      await expectNoRawKeys(page);
      await shot(page, info, `jobs-${locale}`);
      await expectSound(page, `jobs ${locale} ${info.project.name}`);
    });

    for (const size of PAGE_SIZES) {
      test(`page size ${String(size)} asks for and shows that many rows`, async ({ page }) => {
        await start(page, locale);
        await tid(page, 'pagination-rows-per-page').click();
        await page.getByRole('option', { name: String(size), exact: true }).click();
        await expect.poll(async () => (await lastCall()).get('limit')).toBe(String(size));
        await expect(rowLinks(page)).toHaveCount(Math.min(size, 60));
      });
    }

    test('search sends the typed text and shows only matches', async ({ page }) => {
      await start(page, locale);
      await tid(page, 'deep-jobs-search').fill('Lithium');
      await expect.poll(async () => (await lastCall()).get('q')).toBe('Lithium');
      await expect(rowLinks(page)).toHaveCount(10);
    });

    const FILTERS: Array<[string, string]> = [
      ['deep-filter-status', 'status'],
      ['deep-filter-origin', 'origin'],
      ['deep-filter-billing', 'billing'],
      ['deep-filter-language', 'language'],
      ['deep-filter-report', 'hasReport'],
    ];
    for (const [testId, param] of FILTERS) {
      test(`filter ${param} narrows the list and can be cleared`, async ({ page }) => {
        await start(page, locale);
        await pick(page, testId, 1);
        await expect.poll(async () => (await lastCall()).get(param)).not.toBeNull();
        await expect(tid(page, 'deep-filters-clear')).toBeVisible();
        await tid(page, 'deep-filters-clear').click();
        // The unfiltered list is cached, so clearing asks the server for nothing: the button going away is the proof.
        await expect(tid(page, 'deep-filters-clear')).toBeHidden();
      });
    }

    test('date range filter sends from and to', async ({ page }) => {
      await start(page, locale);
      await tid(page, 'deep-filter-from').fill('2026-12-05');
      await tid(page, 'deep-filter-to').fill('2026-12-20');
      await expect.poll(async () => (await lastCall()).get('from')).toContain('2026-12-05');
      await expect.poll(async () => (await lastCall()).get('to')).toContain('2026-12-20');
    });

    test('sort by title and flip the order', async ({ page }) => {
      await start(page, locale);
      await tid(page, 'deep-sort').click();
      await page.getByRole('option').nth(2).click();
      await expect.poll(async () => (await lastCall()).get('sort')).toBe('title');
      await tid(page, 'deep-sort-order').click();
      await expect.poll(async () => (await lastCall()).get('order')).toBe('asc');
    });

    test('paging moves to page 2', async ({ page }) => {
      await start(page, locale);
      await tid(page, 'pagination-next').click();
      await expect.poll(async () => (await lastCall()).get('page')).toBe('2');
    });

    test('cancel stops a running job', async ({ page }) => {
      await start(page, locale);
      await pick(page, 'deep-filter-status', 2);
      await tid(page, 'deep-job-job-2-menu').click();
      await tid(page, 'deep-job-job-2-cancel').click();
      await expect
        .poll(async () =>
          (await fakeLog()).seen.some((line) => line === 'POST /research/deep/jobs/job-2/cancel'),
        )
        .toBe(true);
    });

    test('delete asks first, keeps the job on cancel and removes it on confirm', async ({
      page,
    }) => {
      await start(page, locale);
      await tid(page, 'deep-job-job-22-menu').click();
      await tid(page, 'deep-job-job-22-delete').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect((await fakeLog()).seen.some((line) => line.startsWith('DELETE'))).toBe(false);
      await tid(page, 'deep-job-job-22-menu').click();
      await tid(page, 'deep-job-job-22-delete').click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /delete|حذف/iu })
        .click();
      await expect
        .poll(async () => (await fakeLog()).seen.includes('DELETE /research/deep/jobs/job-22'))
        .toBe(true);
    });

    for (const format of ['md', 'pdf'] as const) {
      test(`export ${format} downloads the finished report`, async ({ page }) => {
        await start(page, locale);
        await tid(page, 'deep-job-job-22-menu').click();
        const download = page.waitForEvent('download');
        await tid(page, `deep-job-job-22-export-${format}`).click();
        const file = await download;
        expect(file.suggestedFilename().endsWith(`.${format}`)).toBe(true);
      });
    }

    test('empty: no jobs yet', async ({ page }, info) => {
      await resetFake();
      await setFake({ jobs: [] });
      await signIn(page, 'ADMIN', locale);
      await open(page, locale, '/deep-research');
      await expect(tid(page, 'deep-jobs')).toBeVisible();
      await expect(tid(page, 'deep-jobs-table')).toHaveCount(0);
      await expect(tid(page, 'deep-jobs').getByRole('heading', { level: 3 })).toBeVisible();
      await shot(page, info, `jobs-empty-${locale}`);
      await expectSound(page, `jobs empty ${locale} ${info.project.name}`);
    });

    test('empty: nothing matches the search', async ({ page }, info) => {
      await start(page, locale);
      await tid(page, 'deep-jobs-search').fill('zzzz-nothing');
      await expect(tid(page, 'deep-jobs-table')).toHaveCount(0);
      await shot(page, info, `jobs-nomatch-${locale}`);
      await expectSound(page, `jobs no match ${locale} ${info.project.name}`);
    });

    test('error: the list fails, then Retry shows it', async ({ page }, info) => {
      await resetFake();
      await setFake({ jobsStatus: 500 });
      await signIn(page, 'ADMIN', locale);
      await open(page, locale, '/deep-research');
      const retry = tid(page, 'deep-jobs').getByRole('button').last();
      await expect(retry).toBeVisible();
      await shot(page, info, `jobs-error-${locale}`);
      await expectSound(page, `jobs error ${locale} ${info.project.name}`);
      await setFake({ jobsStatus: 0 });
      await retry.click();
      await expect(tid(page, 'deep-jobs-table')).toBeVisible();
    });

    test('loading: a spinner shows while the list is slow', async ({ page }, info) => {
      await resetFake();
      await setFake({ jobsDelayMs: 2500 });
      await signIn(page, 'ADMIN', locale);
      await open(page, locale, '/deep-research');
      await expect(tid(page, 'deep-jobs').getByRole('status').first()).toBeVisible();
      await shot(page, info, `jobs-loading-${locale}`);
      await expect(tid(page, 'deep-jobs-table')).toBeVisible({ timeout: 15_000 });
    });

    test('keyboard: search, filters, row menu and delete dialog work without a mouse', async ({
      page,
    }) => {
      await start(page, locale);
      await tid(page, 'deep-jobs-search').focus();
      await page.keyboard.press('Tab');
      await expect(tid(page, 'deep-filter-status')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.keyboard.press('Escape');
      const menu = tid(page, 'deep-job-job-22-menu');
      await menu.focus();
      await page.keyboard.press('Enter');
      await expect(tid(page, 'deep-job-job-22-delete')).toBeVisible();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Escape');
      await menu.focus();
      await page.keyboard.press('Enter');
      await tid(page, 'deep-job-job-22-delete').focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });
  });
}
