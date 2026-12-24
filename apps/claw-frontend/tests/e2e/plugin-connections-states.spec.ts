import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  CONSENT_ID,
  connectRequest,
  consentRequest,
  fresh,
  type Mock,
  mockNetwork,
} from './helpers/plugin-card-mocks';
import { answerSignInTab, json } from './helpers/plugin-mock-common';
import { expectAxeClean, expectFits, localeText, shot } from './helpers/plugin-shots';
import {
  canRunOnStack,
  type CreatedUser,
  type LocalStack,
  NO_STACK_CREDENTIALS,
  openLocalStack,
  openSignedInContext,
} from './helpers/plugin-stack';
import { settle } from './helpers/settle';

/**
 * Every state of the connect and consent cards, photographed, in two looks (English, light, wide; Arabic, dark,
 * phone), network mocked (K5 proof kit). The connect card: asking, waiting for the sign-in, past its time. The
 * consent card: a read, a change, a delete, the delete's second step, past its time. Each one is checked for
 * sideways scroll, for anything cut off by the window and for serious accessibility violations. The last test
 * is the public marketing page, which is switched off on purpose: it must answer 404 and be in no sitemap.
 */
test.use({ ignoreHTTPSErrors: true });
test.setTimeout(120_000);

const LOOKS = [
  {
    name: 'en-light-1280',
    code: 'en',
    preference: 'EN',
    scheme: 'light',
    viewport: { width: 1280, height: 800 },
    device: {},
  },
  {
    name: 'ar-dark-390',
    code: 'ar',
    preference: 'AR',
    scheme: 'dark',
    viewport: { width: 390, height: 844 },
    device: { hasTouch: true, isMobile: true },
  },
] as const;

let stack: LocalStack;
let member: CreatedUser;
let threadId: string;

test.describe('Platform connect and consent cards: every state (mocked network)', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    member = await stack.createUser('states');
    const created = await stack.call(member.accessToken, 'POST', '/chat-threads', {
      title: 'Platform cards states',
    });
    threadId = String(created.data?.['id']);
  });

  test.afterAll(async () => {
    await stack?.dispose();
  });

  async function openChat(
    browser: Parameters<typeof openSignedInContext>[0],
    look: (typeof LOOKS)[number],
    mock: Mock,
  ): Promise<{ page: Page; context: BrowserContext }> {
    const context = await openSignedInContext(browser, member, look.viewport, look.device, {
      language: look.preference,
      appearance: look.scheme.toUpperCase(),
      colorScheme: look.scheme,
    });
    const page = await context.newPage();
    await mockNetwork(page, threadId, mock);
    await page.goto(`/chat/${threadId}`);
    await settle(page);
    await page.getByPlaceholder(localeText(look.code, 'composerPlaceholder')).fill('open an issue');
    await page.getByRole('button', { name: localeText(look.code, 'sendMessage') }).click();
    await expect.poll(() => mock.sent.length).toBe(1);
    return { page, context };
  }

  for (const look of LOOKS) {
    test.describe(look.name, () => {
      test('connect card: asking', async ({ browser }, info) => {
        const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
        const { page } = await openChat(browser, look, mock);
        const card = page.getByTestId('plugin-connect-card');
        await expect(card).toHaveAttribute('data-phase', 'ask');
        await expect(card.getByRole('button')).toHaveCount(3);
        await expectFits(page, `connect ask ${look.name}`, ['[data-testid="plugin-connect-card"]']);
        await expectAxeClean(
          page,
          info,
          `connect ask ${look.name}`,
          '[data-testid="plugin-connect-card"]',
        );
        await shot(page, `state-connect-ask-${look.name}`, false);
      });

      test('connect card: waiting for the sign-in tab', async ({ browser }, info) => {
        const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
        const { page, context } = await openChat(browser, look, mock);
        await answerSignInTab(context, []);
        const card = page.getByTestId('plugin-connect-card');
        await card.getByRole('button').nth(0).click();
        await expect(card).toHaveAttribute('data-phase', 'waiting');
        await expectFits(page, `connect waiting ${look.name}`, [
          '[data-testid="plugin-connect-card"]',
        ]);
        await expectAxeClean(
          page,
          info,
          `connect waiting ${look.name}`,
          '[data-testid="plugin-connect-card"]',
        );
        await shot(page, `state-connect-waiting-${look.name}`, false);
      });

      test('connect card: past its time', async ({ browser }, info) => {
        const mock = fresh({ connectPending: [connectRequest({ conversationId: threadId })] });
        const { page } = await openChat(browser, look, mock);
        const card = page.getByTestId('plugin-connect-card');
        await expect(card).toBeVisible();
        // The time runs out while the card is on screen.
        mock.connectPending = [
          connectRequest({
            conversationId: threadId,
            expiresAt: new Date(Date.now() + 3000).toISOString(),
          }),
        ];
        await expect(card.getByRole('status')).toBeVisible({ timeout: 20_000 });
        await expect(card.getByRole('button')).toHaveCount(0);
        await expectAxeClean(
          page,
          info,
          `connect expired ${look.name}`,
          '[data-testid="plugin-connect-card"]',
        );
        await shot(page, `state-connect-expired-${look.name}`, false);
      });

      const consents: Array<[string, Record<string, unknown>, number]> = [
        [
          'read',
          {
            riskLevel: 'READ',
            toolName: 'list_items',
            toolTitle: 'List items',
            reason: 'REQUIRED_READ_FIRST_USE',
            argsPreview: '',
            options: { allowChat: false, always: true },
          },
          3,
        ],
        ['change', {}, 4],
        [
          'delete',
          {
            riskLevel: 'DESTRUCTIVE',
            toolName: 'delete_item',
            toolTitle: 'Delete an item',
            reason: 'REQUIRED_EVERY_CALL',
            options: { allowChat: false, always: false },
          },
          2,
        ],
      ];
      for (const [kind, over, buttons] of consents) {
        test(`consent card: ${kind}`, async ({ browser }, info) => {
          const mock = fresh({
            consentPending: [consentRequest({ conversationId: threadId, ...over })],
          });
          const { page } = await openChat(browser, look, mock);
          const card = page.getByTestId('plugin-consent-card');
          await expect(card).toBeVisible({ timeout: 30_000 });
          await expect(card.getByRole('button')).toHaveCount(buttons);
          await expectFits(page, `consent ${kind} ${look.name}`, [
            '[data-testid="plugin-consent-card"]',
          ]);
          await expectAxeClean(
            page,
            info,
            `consent ${kind} ${look.name}`,
            '[data-testid="plugin-consent-card"]',
          );
          await shot(page, `state-consent-${kind}-${look.name}`, false);
        });
      }

      test('consent card: a refused scope reads as a plain sentence', async ({ browser }, info) => {
        const mock = fresh({ consentPending: [consentRequest({ conversationId: threadId })] });
        const { page } = await openChat(browser, look, mock);
        await page.route(`**/api/v1/plugins/consent-requests/${CONSENT_ID}/decision`, (route) =>
          json(route, { message: 'Scope not allowed', code: 'SCOPE_NOT_ALLOWED' }, 400),
        );
        const card = page.getByTestId('plugin-consent-card');
        await expect(card).toBeVisible({ timeout: 30_000 });
        // Allow once, Allow for this chat, Always allow, Deny.
        await card.getByRole('button').nth(2).click();
        await expect(card.getByRole('alert')).toBeVisible();
        await expect(card.getByRole('alert')).not.toContainText('SCOPE_NOT_ALLOWED');
        expect(mock.consentDecisions).toHaveLength(0);
        await expectFits(page, `consent refused ${look.name}`, [
          '[data-testid="plugin-consent-card"]',
        ]);
        await expectAxeClean(
          page,
          info,
          `consent refused ${look.name}`,
          '[data-testid="plugin-consent-card"]',
        );
        await shot(page, `state-consent-refused-${look.name}`, false);
      });

      test('consent card: past its time', async ({ browser }, info) => {
        const mock = fresh({ consentPending: [consentRequest({ conversationId: threadId })] });
        const { page } = await openChat(browser, look, mock);
        const card = page.getByTestId('plugin-consent-card');
        await expect(card).toBeVisible({ timeout: 30_000 });
        // The time runs out while the card is on screen.
        mock.consentPending = [
          consentRequest({
            conversationId: threadId,
            expiresAt: new Date(Date.now() + 3000).toISOString(),
          }),
        ];
        await expect(card.getByRole('status')).toBeVisible({ timeout: 20_000 });
        await expect(card.getByRole('button')).toHaveCount(0);
        expect(mock.consentDecisions).toHaveLength(0);
        await expectAxeClean(
          page,
          info,
          `consent expired ${look.name}`,
          '[data-testid="plugin-consent-card"]',
        );
        await shot(page, `state-consent-expired-${look.name}`, false);
      });
    });
  }

  test('the public marketing page is switched off: 404 in every language, and in no sitemap', async ({
    request,
  }) => {
    for (const path of [
      '/features/platform-connections',
      '/en/features/platform-connections',
      '/ar/features/platform-connections',
      '/de/features/platform-connections',
    ]) {
      const answer = await request.get(path);
      expect(answer.status(), `${path} must answer 404`).toBe(404);
    }
    const sitemap = await request.get('/sitemap.xml');
    expect(await sitemap.text()).not.toContain('platform-connections');
  });
});
