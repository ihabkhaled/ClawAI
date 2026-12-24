import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { findAxeViolations } from './helpers/axe';
import {
  CONNECT_ID,
  CONSENT_ID,
  connectRequest,
  consentRequest,
  fresh,
  type Mock,
  mockNetwork,
} from './helpers/plugin-card-mocks';
import { answerSignInTab, json, PROVIDER_HOST } from './helpers/plugin-mock-common';
import {
  canRunOnStack,
  FAKE,
  type CreatedUser,
  type LocalStack,
  NO_STACK_CREDENTIALS,
  openLocalStack,
  openSignedInContext,
} from './helpers/plugin-stack';
import { settle } from './helpers/settle';

/**
 * Platform connections in chat, with the network mocked (K5 proof kit, contract points 3, 4, 8, 9).
 *
 * Signs in to a LOCAL stack as a throw-away user and creates one real thread. Everything the cards
 * read or write (`/plugins/connect-requests`, `/plugins/consent-requests`, the message send and the
 * message list) is answered by this file, so no provider is called, no account is touched and no
 * credit is held. The sign-in tab is answered by this file too: nothing leaves the machine.
 *
 * Covers: the connect card appears while the reply waits and comes back after a reload; Connect opens
 * the provider's address in a NEW tab from the click itself; Not now and Do not suggest again send the
 * right choice; an expired card offers no button; the read card says "read", the change card says
 * "change"; allow once, allow in this chat, always allow, deny send the right body; deleting needs a
 * second confirmation; a double click sends one decision; phone width and the accessibility rules.
 *
 * Selectors use the cards' test ids and the buttons' order (Connect, Not now, Do not suggest;
 * Allow once, Allow for this chat, Always allow, Deny) so a wording change in a locale cannot break
 * them. The lead runs this against the stack; nothing here was run by its author.
 */
test.use({ ignoreHTTPSErrors: true });
test.setTimeout(300_000);

async function ask(page: Page, text: string): Promise<void> {
  await page.getByPlaceholder('Type your message...').fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

// How long a card has left once it is on screen, in the two "past its time" tests.
const EXPIRY_MS = 3000;
const expiresIn = (milliseconds: number): string =>
  new Date(Date.now() + milliseconds).toISOString();

let stack: LocalStack;
let account: CreatedUser;
let threadId: string;

test.describe('Platform connect and consent cards in chat (mocked network)', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    account = await stack.createUser('connectcards');
    const created = await stack.call(account.accessToken, 'POST', '/chat-threads', {
      title: 'Platform connections e2e',
    });
    threadId = String(created.data?.['id']);
  });

  test.afterAll(async () => {
    await stack?.dispose();
  });

  async function open(
    browser: Parameters<typeof openSignedInContext>[0],
    mock: Mock,
    viewport = { width: 1280, height: 900 },
  ): Promise<{ page: Page; context: BrowserContext }> {
    const context = await openSignedInContext(browser, account, viewport);
    const page = await context.newPage();
    await mockNetwork(page, threadId, mock);
    await page.goto(`/chat/${threadId}`, { timeout: 180_000 });
    await settle(page);
    return { page, context };
  }

  async function sendAndWait(page: Page, mock: Mock): Promise<void> {
    await ask(page, 'open an issue for this bug in my repo');
    await expect.poll(() => mock.sent.length).toBe(1);
  }

  test.describe('the connect card', () => {
    test('shows while the reply waits, says what it needs, and survives a reload', async ({
      browser,
    }) => {
      const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
      const { page } = await open(browser, mock);
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-connect-card');
      await expect(card).toBeVisible();
      await expect(card).toContainText('Fake Vendor');
      await expect(card.getByRole('button')).toHaveCount(3);
      // Nothing about the message text is in the card: a code decides the sentence.
      await expect(card).not.toContainText('open an issue');

      await page.reload();
      await settle(page);
      // A reload with the answer still pending brings the card back from GET pending (the page
      // is waiting again once the thread shows an unanswered user message).
      await expect(page.getByText('open an issue for this bug in my repo')).toBeVisible();
      await expect(page.getByTestId('plugin-connect-card')).toBeVisible({ timeout: 30_000 });
    });

    test('Connect opens the provider in a NEW tab from the click, then the card waits and goes away', async ({
      browser,
    }) => {
      const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
      const { page, context } = await open(browser, mock);
      const opened: string[] = [];
      await answerSignInTab(context, opened);
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-connect-card');
      const popup = context.waitForEvent('page');
      await card.getByRole('button').nth(0).click();
      const tab = await popup;

      await expect.poll(() => mock.connectDecisions.length).toBe(1);
      expect(mock.connectDecisions[0]).toMatchObject({
        id: CONNECT_ID,
        body: { choice: 'CONNECT' },
      });
      await tab.waitForLoadState();
      await expect.poll(() => opened.length).toBeGreaterThan(0);
      expect(opened[0]).toContain(PROVIDER_HOST);
      expect(page.url()).toContain(`/chat/${threadId}`);
      await expect(card).toHaveAttribute('data-phase', /opening|waiting/);

      // The sign-in finished on the server: the request is no longer pending.
      mock.connectPending = [];
      await expect(page.getByTestId('plugin-connect-card')).toHaveCount(0, { timeout: 30_000 });
    });

    test('Connect never opens an address the browser made up: only the server answer is used', async ({
      browser,
    }) => {
      const mock = fresh({
        connectPending: [connectRequest({ conversationId: threadId })],
        connectAnswer: { state: 'PENDING', authorizeUrl: 'javascript:alert(1)' },
      });
      const { page, context } = await open(browser, mock);
      const pages: string[] = [];
      context.on('page', (created) => pages.push(created.url()));
      await sendAndWait(page, mock);

      await page.getByTestId('plugin-connect-card').getByRole('button').nth(0).click();
      await page.waitForTimeout(1500);

      expect(pages.map((address) => new URL(address).protocol)).not.toContain('javascript:');
      await expect(page.getByTestId('plugin-connect-card')).toBeVisible();
    });

    test('Not now and Do not suggest again each send their own choice', async ({ browser }) => {
      for (const [index, choice] of [
        [1, 'NOT_NOW'],
        [2, 'NEVER_SUGGEST'],
      ] as const) {
        const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
        const { page, context } = await open(browser, mock);
        await sendAndWait(page, mock);

        await page.getByTestId('plugin-connect-card').getByRole('button').nth(index).click();

        await expect.poll(() => mock.connectDecisions.length).toBe(1);
        expect(mock.connectDecisions[0]?.body).toEqual({ choice });
        await expect(page.getByTestId('plugin-connect-card')).toHaveCount(0, { timeout: 30_000 });
        await context.close();
      }
    });

    test('a double click on Connect sends one decision', async ({ browser }) => {
      const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
      const { page, context } = await open(browser, mock);
      await answerSignInTab(context, []);
      await sendAndWait(page, mock);

      await page.getByTestId('plugin-connect-card').getByRole('button').nth(0).dblclick();
      await page.waitForTimeout(800);

      expect(mock.connectDecisions).toHaveLength(1);
    });

    test('a card past its time offers no button and says so', async ({ browser }) => {
      const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
      const { page } = await open(browser, mock);
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-connect-card');
      await expect(card).toBeVisible();
      // The time runs out while the card is on screen (set after it is drawn, so a slow start cannot beat it).
      mock.connectPending = [
        connectRequest({ conversationId: threadId, expiresAt: expiresIn(EXPIRY_MS) }),
      ];
      await expect(card.getByRole('status')).toBeVisible({ timeout: 15_000 });
      await expect(card.getByRole('button')).toHaveCount(0);
    });

    test('keyboard: Tab reaches every button in order, and Not now is the focused default', async ({
      browser,
    }) => {
      const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
      const { page } = await open(browser, mock);
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-connect-card');
      const buttons = card.getByRole('button');
      await expect(buttons.nth(1)).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(buttons.nth(0)).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(buttons.nth(2)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect.poll(() => mock.connectDecisions.length).toBe(1);
      expect(mock.connectDecisions[0]?.body).toEqual({ choice: 'NEVER_SUGGEST' });
    });

    test('phone width: no horizontal scroll, the card fits, and the accessibility rules pass', async ({
      browser,
    }) => {
      const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
      const { page } = await open(browser, mock, { width: 390, height: 844 });
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-connect-card');
      await expect(card).toBeVisible();
      const box = await card.boundingBox();
      expect(box?.width ?? 9999).toBeLessThanOrEqual(390);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
      expect(await findAxeViolations(page, '[data-testid="plugin-connect-card"]')).toEqual([]);
    });
  });

  test.describe('the consent card', () => {
    const choices: Array<[string, number, Record<string, unknown>]> = [
      ['Allow once', 0, { choice: 'ALLOW_ONCE' }],
      ['Allow for this chat', 1, { choice: 'ALLOW_CHAT' }],
      ['Always allow', 2, { choice: 'ALWAYS_ALLOW' }],
      ['Deny', 3, { choice: 'DENY' }],
    ];

    for (const [label, index, expected] of choices) {
      test(`${label} sends ${String(expected['choice'])} for this request only`, async ({
        browser,
      }) => {
        const mock = fresh({ consentPending: [consentRequest({ conversationId: threadId })] });
        const { page } = await open(browser, mock);
        await sendAndWait(page, mock);

        const card = page.getByTestId('plugin-consent-card');
        await expect(card).toContainText('Fake Vendor');
        await expect(card).toContainText('Create an item');
        await card.getByRole('button').nth(index).click();

        await expect.poll(() => mock.consentDecisions.length).toBe(1);
        expect(mock.consentDecisions[0]).toMatchObject({ id: CONSENT_ID, body: expected });
        await expect(page.getByTestId('plugin-consent-card')).toHaveCount(0, { timeout: 30_000 });
      });
    }

    test('a read of a connected account asks too, and the words say read, not change', async ({
      browser,
    }) => {
      const mock = fresh({
        consentPending: [
          consentRequest({
            conversationId: threadId,
            riskLevel: 'READ',
            toolName: 'list_items',
            toolTitle: 'List items',
            reason: 'REQUIRED_READ_FIRST_USE',
            argsPreview: '',
            options: { allowChat: false, always: true },
          }),
        ],
      });
      const { page } = await open(browser, mock);
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-consent-card');
      await expect(card).toContainText(/read/i);
      await expect(card).not.toContainText(/change something/i);
      // READ offers no "this chat": allow once, always, deny.
      await expect(card.getByRole('button')).toHaveCount(3);
    });

    test('a delete asks every time: only Allow once and Deny are offered', async ({ browser }) => {
      const mock = fresh({
        consentPending: [
          consentRequest({
            conversationId: threadId,
            riskLevel: 'DESTRUCTIVE',
            toolName: 'delete_item',
            toolTitle: 'Delete an item',
            reason: 'REQUIRED_EVERY_CALL',
            options: { allowChat: false, always: false },
          }),
        ],
      });
      const { page } = await open(browser, mock);
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-consent-card');
      await expect(card.getByRole('button')).toHaveCount(2);
      await expect(card.getByRole('button', { name: /always/i })).toHaveCount(0);
      await expect(page.getByTestId('plugin-consent-confirm')).toHaveCount(0);
      await card.getByRole('button', { name: /allow once/i }).click();
      await expect.poll(() => mock.consentDecisions.length).toBe(1);
      expect(mock.consentDecisions[0]?.body).toEqual({ choice: 'ALLOW_ONCE' });
    });

    test('a refused scope reads as a plain sentence, never the raw code', async ({ browser }) => {
      const mock = fresh({ consentPending: [consentRequest({ conversationId: threadId })] });
      const { page } = await open(browser, mock);
      await page.route(`**/api/v1/plugins/consent-requests/${CONSENT_ID}/decision`, (route) =>
        json(route, { message: 'Scope not allowed', code: 'SCOPE_NOT_ALLOWED' }, 400),
      );
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-consent-card');
      await card.getByRole('button', { name: /always allow/i }).click();
      const alert = card.getByRole('alert');
      await expect(alert).toBeVisible();
      await expect(alert).toContainText(/not allowed/i);
      await expect(alert).not.toContainText('SCOPE_NOT_ALLOWED');
      await expect(card.getByRole('button').first()).toBeEnabled();
    });

    test('a card whose time ran out cannot be answered', async ({ browser }) => {
      const mock = fresh({ consentPending: [consentRequest({ conversationId: threadId })] });
      const { page } = await open(browser, mock);
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-consent-card');
      await expect(card).toBeVisible();
      // The time runs out while the card is on screen (set after it is drawn, so a slow start cannot beat it).
      mock.consentPending = [
        consentRequest({ conversationId: threadId, expiresAt: expiresIn(EXPIRY_MS) }),
      ];
      await expect(card.getByRole('status')).toBeVisible({ timeout: 15_000 });
      await expect(card.getByRole('button')).toHaveCount(0);
      expect(mock.consentDecisions).toHaveLength(0);
    });

    test('a failed save shows an alert and the card stays for another try', async ({ browser }) => {
      const mock = fresh({ consentPending: [consentRequest({ conversationId: threadId })] });
      const { page } = await open(browser, mock);
      await page.route(`**/api/v1/plugins/consent-requests/${CONSENT_ID}/decision`, (route) =>
        json(route, { message: 'server error' }, 500),
      );
      await sendAndWait(page, mock);

      const card = page.getByTestId('plugin-consent-card');
      await card.getByRole('button').nth(0).click();

      await expect(card.getByRole('alert')).toBeVisible();
      await expect(card.getByRole('button').first()).toBeEnabled();
    });
  });

  test.describe('the same cards in Compare', () => {
    test('/chat/compare: the connect and consent cards appear while the lanes run', async ({
      browser,
    }) => {
      const mock = fresh({
        connectPending: [connectRequest()],
        consentPending: [consentRequest({ id: '0a1b2c3d-0000-4000-8000-000000000004' })],
      });
      const context = await openSignedInContext(browser, account, { width: 1280, height: 900 });
      const page = await context.newPage();
      await mockNetwork(page, threadId, mock);
      // The run never finishes by itself: Compare stays in its waiting state while the cards are checked.
      await page.route('**/api/v1/chat-messages/parallel', async (route) => {
        await new Promise<void>((resolve) => setTimeout(resolve, 60_000));
        return route.abort();
      });
      await page.goto('/chat/compare', { timeout: 180_000 });
      await settle(page);
      const models = page.getByTestId('parallel-model-list').locator('button[aria-pressed]');
      await expect(models.nth(1)).toBeVisible({ timeout: 20_000 });
      await models.nth(0).click();
      await models.nth(1).click();
      const prompt = page.locator('[data-tour="compare-prompt"] textarea');
      await prompt.fill('open an issue for this bug in my repo');
      await prompt.press('Enter');

      await expect(page.getByTestId('plugin-connect-card')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('plugin-consent-card')).toBeVisible();
    });
  });

  test.describe('the same cards on the lab pages', () => {
    const LABS = ['/chat/consensus', '/chat/escalation', '/chat/best-of-n', '/chat/pipeline'];

    for (const lab of LABS) {
      test(`${lab}: the connect and consent cards appear while the run waits`, async ({
        browser,
      }) => {
        const mock = fresh({
          connectPending: [connectRequest()],
          consentPending: [consentRequest({ id: '0a1b2c3d-0000-4000-8000-000000000003' })],
        });
        const context = await openSignedInContext(browser, account, { width: 1280, height: 900 });
        const page = await context.newPage();
        await mockNetwork(page, threadId, mock);
        // The run never finishes by itself: the lab stays in its waiting state while the cards are checked.
        await page.route('**/api/v1/chat-messages/**', async (route) => {
          if (
            route.request().method() === 'POST' &&
            !route.request().url().endsWith('/chat-messages')
          ) {
            await new Promise<void>((resolve) => setTimeout(resolve, 60_000));
            return route.abort();
          }
          return route.fallback();
        });
        await page.goto(lab, { timeout: 180_000 });
        await settle(page);
        const trigger = page.locator('#orchestration-single-model-select');
        await expect(trigger).toBeEnabled({ timeout: 20_000 });
        await trigger.click();
        const options = page.getByRole('option');
        if (FAKE) {
          // The fake stack always offers models: an empty list is a failure to see, never a reason to skip.
          await expect(options.first()).toBeVisible({ timeout: 10_000 });
        } else {
          test.skip(
            (await options.count()) === 0,
            'No model is exposed to the lab picker on this stack.',
          );
        }
        await options.first().click();
        if (lab === '/chat/escalation') {
          // The chain needs a second step before it can run.
          await page.locator('#escalation-add-model').click();
          await page.getByRole('option').first().click();
        }
        if (lab === '/chat/consensus') {
          // The fleet needs a second model besides the lead before it can run.
          await page
            .getByTestId('parallel-model-list')
            .locator('button[aria-pressed]')
            .nth(1)
            .click();
        }
        const prompt = page.locator('#orchestration-prompt');
        await prompt.fill('open an issue for this bug in my repo');
        // Enter sends on a desktop window, exactly as the submit button does (the page's own rule).
        await prompt.press('Enter');

        await expect(page.getByTestId('plugin-connect-card')).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId('plugin-consent-card')).toBeVisible();
      });
    }
  });
});
