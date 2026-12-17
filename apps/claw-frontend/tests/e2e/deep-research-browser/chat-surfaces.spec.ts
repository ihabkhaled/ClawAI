import { expect, test, type Page } from '@playwright/test';

import { expectNoAxeViolations } from '../helpers/axe';
import { expectNoHorizontalOverflow } from '../helpers/responsive';

import {
  LOCALES,
  expectNoRawKeys,
  fakeLog,
  open,
  resetFake,
  setFake,
  shot,
  signIn,
  type Locale,
} from './support';

/**
 * Deep research inside chat: the dropdown entry with the remaining count, the gate dialog (warning, paid, no credit),
 * the progress card, the report card and AUTO's suggestion, in English and Arabic at three widths. Cards come from the
 * fake thread (`fake-chat.mts`); nothing here starts a real job.
 */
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

const NO_CREDIT = { ...USED_UP, creditAvailableMicroUsd: 0, blockedBy: 'NO_CREDIT_OR_LIMIT' };

async function openThread(page: Page, locale: Locale): Promise<void> {
  await signIn(page, 'USER', locale);
  await open(page, locale, '/chat/thread-1');
  await expect(page.getByTestId('deep-research-report')).toBeVisible();
}

/** Opens the composer's research chip, whose panel lists the modes. The chip's name ends in the current mode. */
async function openResearchPanel(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /web research|البحث على الويب/iu })
    .first()
    .click();
  await expect(page.getByRole('radio').first()).toBeVisible();
}

async function eligibility(patch: Record<string, unknown>): Promise<void> {
  const base = (await (
    await fetch('http://127.0.0.1:3211/api/v1/research/deep/eligibility')
  ).json()) as Record<string, unknown>;
  await setFake({ eligibility: { ...base, ...patch } });
}

for (const locale of LOCALES) {
  test.describe(`deep research in chat (${locale})`, () => {
    test.beforeEach(async () => {
      await resetFake();
    });

    test('progress card, report card and suggestion render and are sound', async ({
      page,
    }, info) => {
      await openThread(page, locale);
      await expect(page.getByTestId('deep-research-card')).toBeVisible();
      await expect(page.getByTestId('deep-research-suggestion')).toBeVisible();
      await expect(page.getByTestId('deep-research-coverage')).toBeVisible();
      await expectNoRawKeys(page);
      await shot(page, info, `chat-cards-${locale}`);
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page, `chat cards ${locale} ${info.project.name}`);
    });

    test('progress card: Cancel asks first and Open goes to the jobs page', async ({ page }) => {
      await openThread(page, locale);
      const card = page.getByTestId('deep-research-card');
      await expect(card.getByRole('link')).toHaveAttribute('href', /deep-research/u);
      await card.getByRole('button').first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect((await fakeLog()).seen.some((line) => line.includes('/cancel'))).toBe(false);
    });

    test('report card: sources open and Summarize asks for a summary', async ({ page }) => {
      await openThread(page, locale);
      const report = page.getByTestId('deep-research-report');
      await report.locator('summary').first().click();
      await expect(report.getByRole('link').first()).toBeVisible();
      await report.getByRole('button').first().click();
      await expect
        .poll(async () =>
          (await fakeLog()).seen.some((line) =>
            /POST \/deep-research\/messages\/m4\/summary/u.test(line),
          ),
        )
        .toBe(true);
    });

    test('dropdown: the Deep research entry shows how many jobs are left', async ({
      page,
    }, info) => {
      await openThread(page, locale);
      await openResearchPanel(page);
      const option = page.getByTestId('deep-research-option');
      await expect(option).toBeVisible();
      await expect(option).toBeEnabled();
      await expect(option).toContainText('3');
      await shot(page, info, `chat-dropdown-${locale}`);
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page, `chat dropdown ${locale} ${info.project.name}`);
      await option.click();
      await expect(option).toHaveAttribute('aria-checked', 'true');
    });

    test('dropdown: no credit and no count left stays pickable and says why; a plan without it is greyed', async ({
      page,
    }) => {
      await eligibility({ allowance: NO_CREDIT });
      await openThread(page, locale);
      await openResearchPanel(page);
      await expect(page.getByTestId('deep-research-option')).toBeEnabled();
      await expect(page.getByTestId('deep-research-option')).not.toContainText(/deepResearch/u);
      await eligibility({ allowance: { ...USED_UP, blockedBy: 'PLAN_OFF' } });
      await page.reload();
      await openResearchPanel(page);
      await expect(page.getByTestId('deep-research-option')).toBeDisabled();
    });

    test('dropdown: switched off means no entry at all', async ({ page }) => {
      await eligibility({ available: false, reason: 'SWITCHED_OFF', allowance: null });
      await openThread(page, locale);
      await openResearchPanel(page);
      await expect(page.getByTestId('deep-research-option')).toHaveCount(0);
    });

    test('suggestion: Run Deep research asks the server before anything starts', async ({
      page,
    }) => {
      await openThread(page, locale);
      await page.getByTestId('deep-research-suggestion').getByRole('button').first().click();
      await expect.poll(async () => (await fakeLog()).sent.length).toBe(1);
      const body = (await fakeLog()).sent[0] ?? {};
      expect(body['researchMode']).toBe('DEEP_RESEARCH');
      expect(body['confirmedPaid']).toBeUndefined();
    });

    test('gate dialog: a used-up month asks to pay the shown price', async ({ page }, info) => {
      await eligibility({ allowance: USED_UP });
      await openThread(page, locale);
      await page.getByTestId('deep-research-suggestion').getByRole('button').first().click();
      const gate = page.getByTestId('deep-research-gate');
      await expect(gate).toBeVisible();
      await shot(page, info, `chat-gate-paid-${locale}`, false);
      await expectNoAxeViolations(
        page,
        `chat gate paid ${locale} ${info.project.name}`,
        '[data-testid="deep-research-gate"]',
      );
      await page.keyboard.press('Escape');
      await expect(gate).toBeHidden();
      expect((await fakeLog()).sent).toHaveLength(0);
      await openThread(page, locale);
      await page.getByTestId('deep-research-suggestion').getByRole('button').first().click();
      await page.getByTestId('deep-research-gate-confirm').click();
      await expect.poll(async () => (await fakeLog()).sent.length).toBe(1);
      const body = (await fakeLog()).sent[0] ?? {};
      expect(body['confirmedPaid']).toBe(true);
      expect(body['confirmedPriceMicroUsd']).toBe(1_000_000);
    });

    test('gate dialog: no credit and no monthly count is refused with a way to add credit', async ({
      page,
    }, info) => {
      await eligibility({ allowance: NO_CREDIT });
      await openThread(page, locale);
      await page.getByTestId('deep-research-suggestion').getByRole('button').first().click();
      const gate = page.getByTestId('deep-research-gate');
      await expect(gate).toBeVisible();
      await expect(gate.getByRole('link')).toBeVisible();
      await shot(page, info, `chat-gate-nocredit-${locale}`, false);
      await expectNoAxeViolations(
        page,
        `chat gate no credit ${locale} ${info.project.name}`,
        '[data-testid="deep-research-gate"]',
      );
      expect((await fakeLog()).sent).toHaveLength(0);
    });
  });
}
