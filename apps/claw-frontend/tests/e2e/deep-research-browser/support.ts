import { resolve } from 'node:path';

import { expect, type Page, type TestInfo } from '@playwright/test';

import { expectNoAxeViolations } from '../helpers/axe';
import { expectNoHorizontalOverflow } from '../helpers/responsive';

/**
 * Shared pieces of the Deep research browser lane. Every answer comes from the fake API
 * (`scripts/qa/deep-research-browser/fake-api.mts`), so no real job, spend or vendor call happens.
 */
export const FAKE_API = process.env['DR_BROWSER_API'] ?? 'http://127.0.0.1:3211';
export const LOCALES = ['en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

export type Scenario = Record<string, unknown>;

export async function resetFake(): Promise<void> {
  await fetch(`${FAKE_API}/api/v1/__fake/reset`, { method: 'POST' });
}

export async function setFake(patch: Scenario): Promise<void> {
  await fetch(`${FAKE_API}/api/v1/__fake/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ patch }),
  });
}

/** What the fake API saw: every request, and the ones nothing answered. */
export async function fakeLog(): Promise<{
  seen: string[];
  unhandled: string[];
  started: Record<string, unknown>[];
  sent: Record<string, unknown>[];
}> {
  return (await (await fetch(`${FAKE_API}/api/v1/__fake/log`)).json()) as {
    seen: string[];
    unhandled: string[];
    started: Record<string, unknown>[];
    sent: Record<string, unknown>[];
  };
}

/** Signs the page in as the fake account before any script of the page runs. */
export async function signIn(
  page: Page,
  role: 'ADMIN' | 'USER' = 'ADMIN',
  locale: Locale = 'en',
): Promise<void> {
  await setFake({ role, language: locale.toUpperCase() });
  const user = (await (await fetch(`${FAKE_API}/api/v1/auth/me`)).json()) as Record<
    string,
    unknown
  >;
  await page.addInitScript((profile) => {
    // No "new here? take a tour" box over the screen under test.
    window.localStorage.setItem(
      `claw.tours.v1:${String(profile['id'])}`,
      JSON.stringify({ completed: {}, dismissedOffers: {}, offersDisabled: true }),
    );
    window.localStorage.setItem(
      'claw-auth-storage',
      JSON.stringify({
        state: { user: profile, isAuthenticated: true, persistent: true, signedInAt: Date.now() },
        version: 0,
      }),
    );
  }, user);
}

/** Opens a path under a locale and waits for the app shell, not for the network to be quiet. */
export async function open(page: Page, locale: Locale, path: string): Promise<void> {
  await page.goto(`/${locale}${path}`);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  if (locale === 'ar') {
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  }
}

/** One screenshot per screen, device and language, for a person to look at. Not asserted against. */
export async function shot(
  page: Page,
  info: TestInfo,
  name: string,
  fitContent = true,
): Promise<void> {
  // The portal scrolls inside its main area, so a full-page capture is only the window: grow the window to the content.
  const viewport = fitContent ? page.viewportSize() : null;
  const height = await page.evaluate(() =>
    Math.min(
      4000,
      Math.max(
        document.documentElement.scrollHeight,
        ...[...document.querySelectorAll('main, [data-scroll-container], div')]
          .filter((el) => el.scrollHeight > el.clientHeight + 40 && el.clientHeight > 300)
          .map((el) => el.scrollHeight + (window.innerHeight - el.clientHeight)),
      ),
    ),
  );
  if (viewport !== null && height > viewport.height) {
    await page.setViewportSize({ width: viewport.width, height });
  }
  await page.screenshot({
    path: resolve(
      __dirname,
      `../../../../../tmp/dr-browser/shots/${info.project.name}/${name}.png`,
    ),
  });
  if (viewport !== null) {
    await page.setViewportSize(viewport);
  }
}

/** The two checks every screen owes at every size: no sideways scroll, no axe violation. */
export async function expectSound(page: Page, label: string): Promise<void> {
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, label);
}

/** No raw translation key such as `deepResearchJobs.title` is on screen. */
export async function expectNoRawKeys(page: Page): Promise<void> {
  const text = await page.locator('main, body').first().innerText();
  const raw = text
    .split(/\s+/u)
    .filter(
      (word) =>
        /^[a-z][A-Za-z]+\.[a-zA-Z]+\.[a-zA-Z.]+$/u.test(word) && !word.includes('.example.'),
    );
  expect(raw, 'raw translation keys on screen').toEqual([]);
}
