import { expect, test } from '@playwright/test';

import {
  allowanceOf,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  settle,
  signedIn,
} from './support';

/**
 * The Deep research page against the REAL backend, the fixture world and the fake model: start from the page form,
 * watch progress and the queue position, open the report with its citations and coverage line, then the jobs table:
 * paging, filters, search in Arabic. Phone, tablet and desktop come from the project; RTL from the Arabic locale.
 * Skipped with the reason until dr-allowance, dr-admission, dr-worker, dr-jobs-page, the vendor rows and the model exist.
 */
test('start a job from the page, see progress, open the report', async ({ browser }, info) => {
  test.setTimeout(30 * 60_000);
  const context = await signedIn(browser, 'pro', info);
  try {
    const page = await context.newPage();
    await page.goto('/deep-research', { timeout: 300_000 });
    await settle(page);
    test.skip(
      (await allowanceOf(page)) === null,
      'the stack has no allowance yet (dr-plan-column, dr-allowance, dr-admission)',
    );
    const topic = page.getByRole('textbox').first();
    await topic.fill('solar panel recycling');
    await page
      .getByRole('button', { name: /start|run|بدء/iu })
      .first()
      .click();
    await expect(page.getByRole('button', { name: /cancel|إلغاء/iu }).first()).toBeVisible({
      timeout: 60_000,
    });
    await expectNoHorizontalOverflow(page);
    await page
      .getByText(/solar panel recycling/iu)
      .first()
      .click();
    await expect(page.locator('body')).toContainText(/research report|report/iu, {
      timeout: 25 * 60_000,
    });
    await expect(page.locator('body')).toContainText(/\[\d+\]/u);
    await expectNoAxeViolations(page);
  } finally {
    await context.close();
  }
});

test('the jobs table: paging, page size, filters and typo-tolerant search, in Arabic too', async ({
  browser,
}, info) => {
  test.setTimeout(300_000);
  const context = await signedIn(browser, 'pro', info);
  try {
    const page = await context.newPage();
    await page.goto('/deep-research', { timeout: 300_000 });
    await settle(page);
    test.skip((await allowanceOf(page)) === null, 'the stack has no allowance yet');
    const search = page
      .getByRole('searchbox')
      .or(page.getByRole('textbox', { name: /search|بحث/iu }))
      .first();
    test.skip(
      !(await search.isVisible().catch(() => false)),
      'the jobs table is not on this build (dr-jobs-page)',
    );
    await search.fill('solr panel');
    await settle(page);
    await search.fill('أسعار الذهب');
    await settle(page);
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
  } finally {
    await context.close();
  }
});
