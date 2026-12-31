import { mkdirSync } from 'node:fs';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { version } from '../../package.json';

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
 * The menu on small screens and the version in the top bar, in a real browser: the bottom bar follows the side
 * navigation's order; X, the phone's Back button and a second press on More each close the menu and leave
 * no dead history entry; the version is on screen, uncut, from a 320px phone to a 4K wall monitor.
 */
test.use({ ignoreHTTPSErrors: true });
test.setTimeout(240_000);

const PHONE = { width: 360, height: 740 };
const SCREENS = [
  { name: 'phone-320', width: 320, height: 640 },
  { name: 'phone-360', width: 360, height: 740 },
  { name: 'phone-landscape', width: 844, height: 390 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'tablet-1024', width: 1024, height: 1366 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'tv-1920', width: 1920, height: 1080 },
  { name: 'monitor-3840', width: 3840, height: 2160 },
];
const SHOTS = process.env['CONN_SHOTS'];

let stack: LocalStack;
let admin: CreatedUser;

test.describe('Mobile menu and version', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    admin = await stack.createUser('mobilemenu', { isAdmin: true });
  });
  test.afterAll(async () => {
    await stack?.dispose();
  });

  async function open(
    browser: Browser,
    viewport: { width: number; height: number },
    path: string,
    language = 'EN',
  ): Promise<Page> {
    const context = await openSignedInContext(browser, admin, viewport, {}, { language });
    const page = await context.newPage();
    await page.goto(path, { timeout: 180_000 });
    await settle(page);
    return page;
  }

  const menu = (page: Page) => page.locator('[data-mobile-sidebar]');
  const bottomBar = (page: Page) => page.locator('nav.surface-glass');
  const more = (page: Page) => bottomBar(page).getByRole('button');

  async function shot(page: Page, name: string): Promise<void> {
    if (SHOTS === undefined) {
      return;
    }
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/mobile-menu-${name}.png` });
  }

  test('the bottom bar follows the order of the side navigation', async ({ browser }) => {
    const page = await open(browser, PHONE, '/chat');
    const hrefs = (scope: string) =>
      page.locator(`${scope} a`).evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    const tabs = await hrefs('nav.surface-glass');
    const side = (await hrefs('[data-mobile-sidebar] nav')).filter((href) => tabs.includes(href));

    // Chat is pinned first; everything after it follows the side navigation.
    expect(tabs.length).toBeGreaterThan(1);
    expect(tabs[0]).toMatch(/\/chat$/);
    expect(tabs.slice(1)).toEqual([...new Set(side)].filter((href) => href !== tabs[0]));
    await page.context().close();
  });

  test('X, Back and a second press on More close the menu, and Back then leaves the page', async ({
    browser,
  }) => {
    const page = await open(browser, PHONE, '/files');
    // Two full pages of history, so a stray step back would be seen as a wrong address.
    await page.goto('/chat');
    await settle(page);
    const address = page.url();

    await more(page).click();
    await expect(menu(page)).toBeVisible();
    await shot(page, 'open');
    await menu(page).getByRole('button').first().click();
    await expect(menu(page)).toBeHidden();

    await more(page).click();
    await expect(menu(page)).toBeVisible();
    await more(page).click();
    await expect(menu(page)).toBeHidden();

    await more(page).click();
    await expect(menu(page)).toBeVisible();
    await page.goBack();
    await expect(menu(page)).toBeHidden();
    expect(page.url()).toBe(address);

    await page.goBack();
    await expect(page).toHaveURL(/\/files/u);
    await page.context().close();
  });

  test('a menu link leaves no dead Back press, and the current page only closes the menu', async ({
    browser,
  }) => {
    const page = await open(browser, PHONE, '/chat');
    const address = page.url();
    const link = (path: string) => menu(page).locator(`nav a[href$="${path}"]`).first();

    await more(page).click();
    await link('/files').click();
    await expect(page).toHaveURL(/\/files/u);
    await expect(menu(page)).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(address);
    await expect(menu(page)).toBeHidden();

    await more(page).click();
    await link('/chat').click();
    await expect(menu(page)).toBeHidden();
    expect(page.url()).toBe(address);
    await page.context().close();
  });

  for (const path of ['/chat', '/files', '/settings']) {
    for (const language of ['en', 'ar']) {
      test(`no tab is half cut where the strip starts: ${path} ${language}`, async ({
        browser,
      }) => {
        const page = await open(browser, PHONE, `/${language}${path}`, language.toUpperCase());
        const strip = bottomBar(page).getByRole('list');

        // Each tab's distance from the strip's reading-order start.
        await expect
          .poll(() =>
            strip.evaluate((list) => {
              const box = list.getBoundingClientRect();
              const rtl = getComputedStyle(list).direction === 'rtl';
              const spans = [...list.children].map((tab) => {
                const rect = tab.getBoundingClientRect();
                const start = rtl ? box.right - rect.right : rect.left - box.left;
                const current = tab.querySelector('[aria-current="page"]') !== null;
                return { start, end: start + rect.width, current };
              });
              const current = spans.find((span) => span.current);
              return {
                halfCut: spans.filter((span) => span.start < -1 && span.end > 1).length,
                currentCut: current ? current.start < -1 || current.end > box.width + 1 : false,
              };
            }),
          )
          .toEqual({ halfCut: 0, currentCut: false });
        await page.context().close();
      });
    }
  }

  for (const language of ['EN', 'AR']) {
    for (const screen of SCREENS) {
      test(`shows the version, uncut, in the top bar: ${screen.name} ${language}`, async ({
        browser,
      }) => {
        const page = await open(browser, screen, '/files', language);
        const bar = page.getByRole('banner');
        // The side menu and the print copy carry the notice too.
        const label = bar.getByTestId('app-version');

        await expect(label).toBeVisible();
        await expect(label).toHaveText(`v${version}`);
        const [labelBox, barBox] = [await label.boundingBox(), await bar.boundingBox()];
        if (labelBox === null || barBox === null) {
          throw new Error('not laid out');
        }
        expect(labelBox.x).toBeGreaterThanOrEqual(barBox.x);
        expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(barBox.x + barBox.width);
        expect(labelBox.y).toBeGreaterThanOrEqual(barBox.y);
        expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(barBox.y + barBox.height);
        // Nothing is painted over it.
        expect(
          await label.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const points = [box.left + 1, box.left + box.width / 2, box.right - 1];
            return points.every(
              (x) => document.elementFromPoint(x, box.top + box.height / 2) === node,
            );
          }),
        ).toBe(true);
        await shot(page, `version-${screen.name}-${language}`);
        await page.context().close();
      });
    }
  }
});
