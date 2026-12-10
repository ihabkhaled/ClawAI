import { expect, test, type Page } from '@playwright/test';

import { LOCALE_STORAGE_KEY } from '../../src/lib/i18n/i18n.constants';

import {
  canRunOnStack,
  type CreatedUser,
  type LocalStack,
  NO_STACK_CREDENTIALS,
  openLocalStack,
  openSignedInContext,
} from './helpers/local-stack';
import { settle } from './helpers/settle';

/**
 * Nothing on the chat pages is cut off on a tablet held upright.
 *
 * The sidebar takes 256px, so a 768px tablet leaves the page about 460px. The chat list used to
 * switch to two panes at the WINDOW's 768px breakpoint, and the second pane hung off the screen.
 * A sideways-scroll check does not see that (the wrapper clips it), so this measures every visible
 * element against the content area itself.
 */
test.use({ ignoreHTTPSErrors: true });

const PAGE_TIMEOUT_MS = 180_000;

const TABLETS = [
  { width: 768, height: 1024 },
  { width: 810, height: 1080 },
  { width: 834, height: 1194 },
] as const;

const LOCALES = [
  { locale: 'en', preference: 'EN' },
  { locale: 'ar', preference: 'AR' },
] as const;

const WIDE_ANSWER = [
  'A wide answer.',
  '',
  `https://example.com/${'a-very-long-unbroken-path-segment'.repeat(6)}`,
  '',
  '| Provider | Input price | Output price | Context window | Latency | Notes about the model |',
  '| --- | --- | --- | --- | --- | --- |',
  '| Example | 0.10 | 0.40 | 1000000 | 820 ms | A long note that keeps this table wide |',
  '',
  '```ts',
  `const line = '${'x'.repeat(160)}';`,
  '```',
].join('\n');

let stack: LocalStack;
let account: CreatedUser;
let threadId: string;

/**
 * Visible elements that stick out of the content area. Content inside a block that scrolls
 * sideways on purpose (a table or a code block) is reachable, so it does not count.
 */
async function findClipped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (main === null) {
      return ['no main element'];
    }
    const bounds = main.getBoundingClientRect();
    const scrollsSideways = (element: Element): boolean => {
      for (let up = element.parentElement; up !== null && up !== main; up = up.parentElement) {
        const overflow = getComputedStyle(up).overflowX;
        const box = up.getBoundingClientRect();
        const fits = box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
        if ((overflow === 'auto' || overflow === 'scroll') && fits) {
          return true;
        }
      }
      return false;
    };
    return Array.from(main.querySelectorAll('*'))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1 || element.closest('.sr-only') !== null) {
          return false;
        }
        if (getComputedStyle(element).visibility === 'hidden') {
          return false;
        }
        const outside = box.right > bounds.right + 1 || box.left < bounds.left - 1;
        return outside && !scrollsSideways(element);
      })
      .slice(0, 5)
      .map((element) => {
        const box = element.getBoundingClientRect();
        return `${element.tagName.toLowerCase()} ${String(Math.round(box.left))}..${String(Math.round(box.right))} outside ${String(Math.round(bounds.left))}..${String(Math.round(bounds.right))}`;
      });
  });
}

async function openChat(page: Page, locale: string, path: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
    },
    [LOCALE_STORAGE_KEY, locale] as const,
  );
  await page.goto(`/${locale}${path}`, { timeout: PAGE_TIMEOUT_MS });
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr', {
    timeout: PAGE_TIMEOUT_MS,
  });
}

test.describe('Chat on an upright tablet', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(600_000);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    account = await stack.createUser('chattablet');
    const created = await stack.call(account.accessToken, 'POST', '/chat-threads', {
      title: 'A conversation with a fairly long title that has to be shortened on a tablet',
    });
    threadId = String(created.data?.['id']);
  });

  test.afterAll(async () => {
    await stack?.dispose();
  });

  for (const { locale, preference } of LOCALES) {
    test(`nothing is cut off (${locale})`, async ({ browser }) => {
      await stack.call(account.accessToken, 'PATCH', '/users/me/preferences', {
        languagePreference: preference,
      });
      const session = {
        ...account,
        user: { ...account.user, languagePreference: preference } as never,
      };

      for (const viewport of TABLETS) {
        const context = await openSignedInContext(browser, session, viewport, { hasTouch: true });
        const page = await context.newPage();
        await page.route(`**/api/v1/chat-messages/thread/${threadId}?**`, (route) =>
          route.fulfill({
            json: {
              data: [
                {
                  id: 'qa-wide-answer',
                  threadId,
                  role: 'ASSISTANT',
                  content: WIDE_ANSWER,
                  provider: 'GEMINI',
                  model: 'gemini-3.1-flash-lite',
                  routingMode: 'AUTO',
                  routerModel: null,
                  usedFallback: false,
                  inputTokens: 10,
                  outputTokens: 20,
                  feedback: null,
                  latencyMs: 820,
                  metadata: null,
                  createdAt: new Date().toISOString(),
                },
              ],
              meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
            },
          }),
        );
        const size = `${String(viewport.width)}x${String(viewport.height)}`;

        await openChat(page, locale, '/chat');
        await expect(page.locator('main [data-tour="chat-list-search"]')).toBeVisible({
          timeout: PAGE_TIMEOUT_MS,
        });
        await settle(page);
        expect.soft(await findClipped(page), `thread list ${locale} ${size}`).toEqual([]);

        await openChat(page, locale, `/chat/${threadId}`);
        await expect(page.getByText('A wide answer.')).toBeVisible({ timeout: PAGE_TIMEOUT_MS });
        await settle(page);
        expect.soft(await findClipped(page), `conversation ${locale} ${size}`).toEqual([]);
        // The routing mode beside the title is words on one line, never the stored code.
        // The messages are mocked and arrive first; the conversation itself is a real request.
        const mode = page.getByTestId('chat-thread-routing-mode');
        await expect(mode).toBeVisible({ timeout: PAGE_TIMEOUT_MS });
        await expect(mode).not.toHaveText(/AUTO/);
        const modeBox = await mode.boundingBox();
        expect
          .soft(modeBox?.height ?? 0, `routing mode stays on one line ${size}`)
          .toBeLessThan(24);

        await context.close();
      }
    });
  }

  test('a wide window keeps the list and the starter pane side by side', async ({ browser }) => {
    await stack.call(account.accessToken, 'PATCH', '/users/me/preferences', {
      languagePreference: 'EN',
    });
    const session = { ...account, user: { ...account.user, languagePreference: 'EN' } as never };
    for (const viewport of [
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      const context = await openSignedInContext(browser, session, viewport);
      const page = await context.newPage();
      await openChat(page, 'en', '/chat');
      const starter = page.getByRole('heading', { name: 'Select a thread or start a new chat' });
      await expect(starter).toBeVisible({ timeout: PAGE_TIMEOUT_MS });
      await settle(page);
      expect.soft(await findClipped(page), `thread list ${String(viewport.width)}`).toEqual([]);
      await context.close();
    }
  });
});
