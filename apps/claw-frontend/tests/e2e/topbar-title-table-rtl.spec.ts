import { expect, test, type Page } from '@playwright/test';

import { LOCALE_STORAGE_KEY } from '../../src/lib/i18n/i18n.constants';

import {
  canRunOnStack,
  NO_STACK_CREDENTIALS,
  openLocalStack,
  openSignedInContext,
  type CreatedUser,
  type LocalStack,
} from './helpers/local-stack';
import { expectNoHorizontalOverflow } from './helpers/responsive';
import { settle } from './helpers/settle';

/**
 * Two defects seen on production on 2026-12-03: the top bar page title was 0 to 16px wide on a
 * phone held sideways, and Arabic table headers stayed left aligned over right aligned cells.
 * jsdom lays nothing out, so only a real browser can measure either.
 */

// A title shorter than this must show in full; a longer one gets at least this much.
const READABLE_TITLE_PX = 96;
const SECONDARY_CONTROLS = 5;
const PAGE_TIMEOUT_MS = 180_000;
// View details and the More menu on one line; seven buttons made 221px rows before.
const MAX_USER_ROW_PX = 100;

const VIEWPORTS = [
  { name: '390x844-touch', width: 390, height: 844, touch: true },
  { name: '844x390-touch', width: 844, height: 390, touch: true },
  { name: '844x390-mouse', width: 844, height: 390, touch: false },
  { name: '932x430-touch', width: 932, height: 430, touch: true },
  { name: '768x1024-touch', width: 768, height: 1024, touch: true },
  { name: '1024x768-mouse', width: 1024, height: 768, touch: false },
  // 1264 beside the 256px sidebar and the bar's 48px padding is the 60rem edge: the narrowest bar
  // with every control inline, so the one where the title has the least room.
  { name: '1264x720-mouse', width: 1264, height: 720, touch: false },
  { name: '1280x720-mouse', width: 1280, height: 720, touch: false },
  { name: '1440x900-mouse', width: 1440, height: 900, touch: false },
] as const;

const LOCALES = [
  { locale: 'en', preference: 'EN' },
  { locale: 'ar', preference: 'AR' },
] as const;

const ACCOUNTS = [
  { name: 'admin', path: '/admin/highlights' },
  { name: 'user', path: '/files' },
] as const;

// Admin pages with a data table; the last four showed centred headers on production.
const TABLE_PAGES = [
  '/admin/users',
  '/routing/models',
  '/workspace/sync-health',
  '/workspace/app-configs',
  '/research/providers',
] as const;

type Account = (typeof ACCOUNTS)[number]['name'];

let stack: LocalStack;
const accounts = new Map<Account, CreatedUser>();

/** The stored account language wins over the address, so a pass sets both. */
async function useLanguage(session: CreatedUser, preference: string): Promise<CreatedUser> {
  await stack.call(session.accessToken, 'PATCH', '/users/me/preferences', {
    languagePreference: preference,
  });
  return { ...session, user: { ...session.user, languagePreference: preference } as never };
}

async function openPage(
  page: Page,
  locale: string,
  path: string,
): Promise<ReturnType<Page['getByRole']>> {
  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
    },
    [LOCALE_STORAGE_KEY, locale] as const,
  );
  await page.goto(`/${locale}${path}`, { timeout: PAGE_TIMEOUT_MS });
  const title = page.locator('header[data-top-obstacle] h1');
  await expect(title).toBeAttached({ timeout: PAGE_TIMEOUT_MS });
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr', {
    timeout: PAGE_TIMEOUT_MS,
  });
  await settle(page);
  return title;
}

/**
 * The side each header and each first-row cell actually reads from, column by column. A `th` with no
 * alignment of its own computes to the browser's `center`, which matches no cell.
 */
async function measureTable(
  page: Page,
): Promise<{ headers: string[]; cells: string[]; rowHeights: number[] }> {
  return page
    .locator('main table')
    .first()
    .evaluate((table) => {
      const side = (element: Element): string => {
        const value = getComputedStyle(element).textAlign;
        const rtl = getComputedStyle(element).direction === 'rtl';
        if (value === 'start') {
          return rtl ? 'right' : 'left';
        }
        if (value === 'end') {
          return rtl ? 'left' : 'right';
        }
        return value;
      };
      return {
        headers: Array.from(table.querySelectorAll('thead th'), side),
        cells: Array.from(table.querySelectorAll('tbody tr:first-child td'), side),
        rowHeights: Array.from(table.querySelectorAll('tbody tr'), (row) =>
          Math.round(row.getBoundingClientRect().height),
        ).slice(0, 5),
      };
    });
}

test.describe('Top bar title and right-to-left tables', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(900_000);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    accounts.set('admin', await stack.createUser('tbadmin', { isAdmin: true }));
    accounts.set('user', await stack.createUser('tbuser'));
  });

  test.afterAll(async () => {
    process.stdout.write(`cleanup ${await stack.dispose()}\n`);
  });

  for (const { locale, preference } of LOCALES) {
    for (const { name, path } of ACCOUNTS) {
      test(`the page title stays readable (${locale}, ${name})`, async ({ browser }) => {
        const session = await useLanguage(accounts.get(name) as CreatedUser, preference);
        for (const viewport of VIEWPORTS) {
          const context = await openSignedInContext(browser, session, viewport, {
            hasTouch: viewport.touch,
            isMobile: viewport.touch,
          });
          const page = await context.newPage();
          const title = await openPage(page, locale, path);
          const header = page.locator('header[data-top-obstacle]');
          const measured = await title.evaluate((element) => {
            const bar = element.closest('header') as HTMLElement;
            return {
              title: element.clientWidth,
              natural: element.scrollWidth,
              bar: bar.clientWidth,
              barOverflow: bar.scrollWidth - bar.clientWidth,
              pageOverflow:
                document.documentElement.scrollWidth - document.documentElement.clientWidth,
              outside: Array.from(bar.querySelectorAll('button')).filter((button) => {
                const box = button.getBoundingClientRect();
                return box.width > 0 && (box.left < -1 || box.right > window.innerWidth + 1);
              }).length,
            };
          });

          // Every secondary control is inline, or behind a More button the keyboard can open.
          const trigger = header.getByTestId('topbar-overflow-trigger');
          const collapsed = await trigger.isVisible();
          let panelInside = true;
          if (collapsed) {
            await trigger.focus();
            await page.keyboard.press('Enter');
          }
          const holder = collapsed
            ? page.getByTestId('topbar-overflow-panel')
            : header.getByTestId('topbar-inline-controls');
          await expect(holder).toBeVisible();
          const controls = holder.getByRole('button');
          await expect(controls).toHaveCount(SECONDARY_CONTROLS);
          for (const control of await controls.all()) {
            await expect(control).toBeVisible();
            await expect(control).toHaveAccessibleName(/\S/);
          }
          if (collapsed) {
            const box = await holder.boundingBox();
            panelInside =
              box !== null &&
              box.x >= -1 &&
              box.x + box.width <= viewport.width + 1 &&
              box.y + box.height <= viewport.height + 1;
            // Tab walks all of them: opening the panel puts focus on the first.
            const reached = new Set<string>();
            for (let step = 0; step < SECONDARY_CONTROLS; step += 1) {
              reached.add(
                await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''),
              );
              await page.keyboard.press('Tab');
            }
            reached.delete('');
            expect.soft(reached.size, `Tab order at ${viewport.name}`).toBe(SECONDARY_CONTROLS);
            await page.keyboard.press('Escape');
            await expect(trigger).toBeFocused();
          }
          process.stdout.write(
            `${locale} ${name} ${viewport.name} ${JSON.stringify({ ...measured, more: collapsed, panelInside })}\n`,
          );

          expect
            .soft(measured.title, `title width at ${viewport.name}`)
            .toBeGreaterThanOrEqual(Math.min(measured.natural, READABLE_TITLE_PX));
          expect
            .soft(measured.barOverflow, `bar overflow at ${viewport.name}`)
            .toBeLessThanOrEqual(1);
          expect.soft(measured.outside, `clipped controls at ${viewport.name}`).toBe(0);
          expect.soft(panelInside, `More panel inside the screen at ${viewport.name}`).toBe(true);
          await expectNoHorizontalOverflow(page);
          await context.close();
        }
      });
    }

    test(`table headers align with their cells (${locale})`, async ({ browser }) => {
      const session = await useLanguage(accounts.get('admin') as CreatedUser, preference);
      const context = await openSignedInContext(browser, session, { width: 1440, height: 900 });
      const page = await context.newPage();
      for (const path of TABLE_PAGES) {
        await openPage(page, locale, path);
        await expect(page.locator('main tbody td').first(), path).toBeVisible({
          timeout: PAGE_TIMEOUT_MS,
        });
        const measured = await measureTable(page);
        process.stdout.write(`${locale} ${path} ${JSON.stringify(measured)}
`);

        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
        expect.soft(measured.headers.length, `headers on ${path}`).toBeGreaterThan(0);
        expect.soft(measured.headers, `header sides on ${path}`).toEqual(measured.cells);
        if (path === '/admin/users') {
          expect
            .soft(Math.max(...measured.rowHeights), 'tallest user row')
            .toBeLessThanOrEqual(MAX_USER_ROW_PX);
          const sideways = await page
            .locator('main table')
            .first()
            .evaluate((table) => {
              const box = table.parentElement as HTMLElement;
              return box.scrollWidth - box.clientWidth;
            });
          expect.soft(sideways, 'sideways scroll of the users table').toBeLessThanOrEqual(1);
          // Every other row action is behind More, which the keyboard opens.
          const more = page.locator('main tbody tr button[aria-haspopup="menu"]').first();
          await more.focus();
          await page.keyboard.press('Enter');
          await expect(page.getByRole('menu').getByRole('menuitem').first()).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(more).toBeFocused();
        }
      }
      await context.close();
    });
  }
});
