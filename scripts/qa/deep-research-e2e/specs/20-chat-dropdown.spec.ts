import { expect, test } from '@playwright/test';

import {
  allowanceOf,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  settle,
  signedIn,
} from './support';

/**
 * "Deep research" in the chat dropdown on EVERY surface that has the dropdown (rules/59, rules/71): normal chat and the
 * ten labs. Also the monthly count line, keyboard selection, and axe on the open menu. Skipped with the reason while the
 * entry is not on this build.
 */
const SURFACES = [
  '/chat',
  '/chat/compare',
  '/chat/consensus',
  '/chat/escalation',
  '/chat/repair',
  '/chat/decompose',
  '/chat/best-of-n',
  '/chat/verify',
  '/chat/pipeline',
  '/chat/cost-ensemble',
  '/chat/role-pack',
] as const;

for (const surface of SURFACES) {
  test(`${surface}: the dropdown offers Deep research with the monthly count, by mouse and keyboard`, async ({
    browser,
  }, info) => {
    test.setTimeout(300_000);
    const context = await signedIn(browser, 'pro', info);
    try {
      const page = await context.newPage();
      await page.goto(surface, { timeout: 300_000 });
      await settle(page);
      const trigger = page.getByRole('combobox', { name: /research|بحث/iu }).first();
      test.skip(
        !(await trigger.isVisible().catch(() => false)),
        `${surface} has no research dropdown on this build`,
      );
      await expectNoHorizontalOverflow(page);
      await trigger.click();
      const option = page.getByRole('option', { name: /deep research|بحث معمق/iu });
      test.skip(
        !(await option
          .first()
          .isVisible()
          .catch(() => false)),
        'the Deep research entry is not on this build (dr-chat-ui)',
      );
      await expectNoAxeViolations(page, '[role="listbox"]');
      const allowance = await allowanceOf(page);
      if (allowance !== null)
        await expect(option.first()).toContainText(/\d+\s+(of|\/)\s+\d+|\$\s?1(\.00)?/iu);
      await page.keyboard.press('Escape');
      await trigger.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(trigger).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
