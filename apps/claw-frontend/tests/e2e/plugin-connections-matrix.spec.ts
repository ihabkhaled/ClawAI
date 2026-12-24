import { expect, test, type Page } from '@playwright/test';

import { connectRequest, consentRequest, fresh, mockNetwork } from './helpers/plugin-card-mocks';
import {
  fresh as freshConnections,
  mockNetwork as mockConnections,
} from './helpers/plugin-connections-mocks';
import { expectAxeClean, expectFits, localeText, shot, shotElement } from './helpers/plugin-shots';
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
 * Platform connections on every screen size, language and colour scheme (network mocked, K5 proof kit).
 *
 * One test per combination of window (390, 768 and 1280 wide, portrait and landscape), language (English and
 * Arabic, right to left) and colour scheme (light and dark). In each one: the chat with a connect card and a
 * consent card waiting, the connections page as an ordinary user and as an administrator, and the sign-in
 * landing (success and failure). Every screen is checked for sideways scroll, for anything cut off by the window
 * and for serious or critical accessibility violations, and a screenshot is written for a person to look at.
 * Selectors are test ids and roles, never a sentence, so the Arabic run reads like the English one.
 */
test.use({ ignoreHTTPSErrors: true });
test.setTimeout(180_000);

const SIZES = [
  { name: '390x844-portrait', width: 390, height: 844, touch: true },
  { name: '844x390-landscape', width: 844, height: 390, touch: true },
  { name: '768x1024-portrait', width: 768, height: 1024, touch: true },
  { name: '1024x768-landscape', width: 1024, height: 768, touch: true },
  { name: '800x1280-portrait', width: 800, height: 1280, touch: false },
  { name: '1280x800-landscape', width: 1280, height: 800, touch: false },
] as const;
const LANGUAGES = [
  { code: 'en', preference: 'EN', dir: 'ltr' },
  { code: 'ar', preference: 'AR', dir: 'rtl' },
] as const;
const SCHEMES = ['light', 'dark'] as const;

let stack: LocalStack;
let member: CreatedUser;
let admin: CreatedUser;
let threadId: string;

test.describe('Platform connections: sizes, languages and colour schemes (mocked network)', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    member = await stack.createUser('matrixmember');
    admin = await stack.createUser('matrixadmin', { isAdmin: true });
    const created = await stack.call(member.accessToken, 'POST', '/chat-threads', {
      title: 'Platform connections matrix',
    });
    threadId = String(created.data?.['id']);
  });

  test.afterAll(async () => {
    await stack?.dispose();
  });

  async function expectLanguageAndScheme(
    page: Page,
    language: (typeof LANGUAGES)[number],
    scheme: (typeof SCHEMES)[number],
  ): Promise<void> {
    await expect(page.locator('html')).toHaveAttribute('lang', language.code);
    await expect(page.locator('html')).toHaveAttribute('dir', language.dir);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(scheme === 'dark');
  }

  for (const size of SIZES) {
    for (const language of LANGUAGES) {
      for (const scheme of SCHEMES) {
        const combo = `${language.code}-${scheme}-${size.name}`;
        test(`${combo}: the chat cards, the connections page, the landing`, async ({
          browser,
        }, info) => {
          const preferences = {
            language: language.preference,
            appearance: scheme.toUpperCase(),
            colorScheme: scheme,
          };
          const viewport = { width: size.width, height: size.height };
          const device = size.touch ? { hasTouch: true, isMobile: true } : {};

          // 1. The chat: a connect card and a consent card wait for the reply.
          const context = await openSignedInContext(browser, member, viewport, device, preferences);
          const page = await context.newPage();
          const mock = fresh({
            connectPending: [connectRequest({ conversationId: threadId })],
            consentPending: [
              consentRequest({
                conversationId: threadId,
                argsPreview: '{"title":"Buy milk","note":"two litres, semi-skimmed"}',
              }),
            ],
          });
          await mockNetwork(page, threadId, mock);
          await page.goto(`/chat/${threadId}`);
          await settle(page);
          await expectLanguageAndScheme(page, language, scheme);
          const box = page.getByPlaceholder(localeText(language.code, 'composerPlaceholder'));
          await box.fill('open an issue for this bug in my repo');
          // A touch keyboard turns Enter into a new line, so the send button is pressed on every size.
          await page
            .getByRole('button', { name: localeText(language.code, 'sendMessage') })
            .click();
          await expect.poll(() => mock.sent.length).toBe(1);
          const connectCard = page.getByTestId('plugin-connect-card');
          const consentCard = page.getByTestId('plugin-consent-card');
          await expect(connectCard).toBeVisible({ timeout: 30_000 });
          await expect(consentCard).toBeVisible();
          await expectFits(page, `${combo} chat`, [
            '[data-testid="plugin-connect-card"]',
            '[data-testid="plugin-consent-card"]',
          ]);
          await expectAxeClean(
            page,
            info,
            `${combo} chat cards`,
            '[data-testid="plugin-connect-prompts"], [data-testid="plugin-consent-card"]',
          );
          // A short window cannot hold both cards: bring the first into view, and let the picture grow to the content.
          await connectCard.scrollIntoViewIfNeeded();
          await shot(page, `chat-${combo}`);
          await shotElement(connectCard, `card-connect-${combo}`);
          await shotElement(consentCard, `card-consent-${combo}`);
          await context.close();

          // 2. The connections page, as an ordinary user (details open on the connected platform).
          const asMember = await openSignedInContext(
            browser,
            member,
            viewport,
            device,
            preferences,
          );
          const memberPage = await asMember.newPage();
          await mockConnections(memberPage, freshConnections());
          await memberPage.goto('/plugins/connections');
          await settle(memberPage);
          await expectLanguageAndScheme(memberPage, language, scheme);
          const cards = memberPage.getByTestId('plugin-connection-card');
          await expect(cards).toHaveCount(2);
          await cards.filter({ hasText: 'Fake Vendor' }).locator('summary').click();
          await expectFits(memberPage, `${combo} connections (user)`, [
            '[data-testid="plugin-connection-card"]',
          ]);
          await expectAxeClean(memberPage, info, `${combo} connections page (user)`);
          await shot(memberPage, `connections-user-${combo}`);

          // 3. The sign-in landing, success and failure, in the same session.
          await memberPage.goto('/plugins/connected?slug=fake-vendor&connected=1');
          const landing = memberPage.getByTestId('plugin-connected-landing');
          await expect(landing).toBeVisible();
          await expectFits(memberPage, `${combo} landing (success)`, [
            '[data-testid="plugin-connected-landing"]',
          ]);
          await expectAxeClean(memberPage, info, `${combo} landing (success)`);
          await shot(memberPage, `landing-success-${combo}`);
          await memberPage.goto('/plugins/connected?slug=fake-vendor&connected=0&reason=denied');
          await expect(landing).toBeVisible();
          await expectFits(memberPage, `${combo} landing (failure)`, [
            '[data-testid="plugin-connected-landing"]',
          ]);
          await expectAxeClean(memberPage, info, `${combo} landing (failure)`);
          await shot(memberPage, `landing-failure-${combo}`);
          await asMember.close();

          // 4. The connections page as an administrator: the platform without an app shows with its setup link.
          const asAdmin = await openSignedInContext(browser, admin, viewport, device, preferences);
          const adminPage = await asAdmin.newPage();
          await mockConnections(adminPage, freshConnections());
          await adminPage.goto('/plugins/connections');
          await settle(adminPage);
          await expect(adminPage.getByTestId('plugin-connection-card')).toHaveCount(3);
          await expectFits(adminPage, `${combo} connections (admin)`, [
            '[data-testid="plugin-connection-card"]',
          ]);
          await expectAxeClean(adminPage, info, `${combo} connections page (admin)`);
          await shot(adminPage, `connections-admin-${combo}`);
          await asAdmin.close();
        });
      }
    }
  }
});
