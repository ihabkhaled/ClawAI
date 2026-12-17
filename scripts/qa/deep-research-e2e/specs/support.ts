import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { STACK_URL } from '../../../../apps/claw-frontend/tests/e2e/helpers/local-stack';
import { expectNoAxeViolations } from '../../../../apps/claw-frontend/tests/e2e/helpers/axe';
import { expectNoHorizontalOverflow } from '../../../../apps/claw-frontend/tests/e2e/helpers/responsive';
import { signInAsWebApp } from '../../../../apps/claw-frontend/tests/e2e/helpers/web-session';
import { AUTH_STORAGE_KEY } from '../../../../apps/claw-frontend/src/constants/auth.constants';
import { TOUR_STORAGE_KEY_PREFIX } from '../../../../apps/claw-frontend/src/constants/tour.constants';
import { readAccessToken } from '../../../../apps/claw-frontend/tests/e2e/helpers/web-session';
import { settle } from '../../../../apps/claw-frontend/tests/e2e/helpers/settle';

export { STACK_URL, expectNoAxeViolations, expectNoHorizontalOverflow, settle };

type SeededUser = { email: string; password: string; id: string };

/** The users seed-users.mjs wrote (git-ignored tmp/). A missing file fails loudly: nothing is guessed. */
export function seeded(key: string): SeededUser {
  const file = resolve(__dirname, '../../../../tmp/dr-e2e/users.json');
  const all = JSON.parse(readFileSync(file, 'utf8')) as Record<string, SeededUser>;
  const user = all[key];
  if (user === undefined) throw new Error(`no seeded user ${key}: run seed-users.mjs`);
  return user;
}

export const deviceOf = (info: TestInfo): 'desktop' | 'tablet' | 'phone' =>
  info.project.name.endsWith('phone')
    ? 'phone'
    : info.project.name.endsWith('tablet')
      ? 'tablet'
      : 'desktop';

type Cookies = Awaited<ReturnType<typeof signInAsWebApp>>;

const SESSION_FILE_MAX_AGE_MS = 8 * 60_000; // a cached sign-in is reused for this long, well inside the refresh cookie's life
const sessionsInThisProcess = new Map<string, Cookies>();

/**
 * One real sign-in per user, then reused (in memory, and on disk for a few minutes across runs) so the login rate
 * limit (HTTP 429, Retry-After 10) is never met. The suite runs one worker, so contexts never use a cookie at once.
 */
function sessionFile(email: string): string {
  return resolve(
    __dirname,
    '../../../../tmp/dr-e2e/sessions',
    `${email.replaceAll(/[^a-z0-9]/giu, '_')}.json`,
  );
}

function saveCookies(email: string, cookies: Cookies): void {
  const file = sessionFile(email);
  mkdirSync(resolve(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify({ savedAt: Date.now(), cookies }));
  sessionsInThisProcess.set(email, cookies);
}

async function cookiesFor(email: string, password: string): Promise<Cookies> {
  const cached = sessionsInThisProcess.get(email);
  if (cached !== undefined) return cached;
  try {
    const saved = JSON.parse(readFileSync(sessionFile(email), 'utf8')) as {
      savedAt: number;
      cookies: Cookies;
    };
    if (Date.now() - saved.savedAt < SESSION_FILE_MAX_AGE_MS) {
      sessionsInThisProcess.set(email, saved.cookies);
      return saved.cookies;
    }
  } catch {
    // no usable file: sign in below
  }
  const cookies = await signInAsWebApp(STACK_URL, { email, password });
  saveCookies(email, cookies);
  return cookies;
}

/** A signed-in browser context at the project's own viewport, using the user's one cached sign-in. */
export async function contextFor(
  browser: Browser,
  who: { id: string; email: string; password: string },
  info: TestInfo,
): Promise<BrowserContext> {
  const cookies = await cookiesFor(who.email, who.password);
  const context = await browser.newContext({
    hasTouch: info.project.use.hasTouch ?? false,
    isMobile: info.project.use.isMobile ?? false,
    baseURL: STACK_URL,
    ignoreHTTPSErrors: true,
    viewport: info.project.use.viewport ?? { width: 1440, height: 900 },
    storageState: {
      cookies,
      origins: [
        {
          origin: new URL(STACK_URL).origin,
          localStorage: [
            {
              name: AUTH_STORAGE_KEY,
              value: JSON.stringify({
                state: {
                  user: { id: who.id },
                  isAuthenticated: true,
                  persistent: true,
                  signedInAt: Date.now(),
                },
                version: 0,
              }),
            },
            {
              name: `${TOUR_STORAGE_KEY_PREFIX}:${who.id}`,
              value: JSON.stringify({ completed: {}, dismissedOffers: {}, offersDisabled: true }),
            },
          ],
        },
      ],
    },
  });
  // The refresh cookie rotates on use: hand the newest one back before the context closes, so the next context
  // continues the same sign-in instead of presenting a spent cookie.
  const close = context.close.bind(context);
  context.close = async (options) => {
    const state = await context.storageState().catch(() => null);
    if (state !== null && state.cookies.length > 0) saveCookies(who.email, state.cookies);
    await close(options);
  };
  return context;
}

/** A signed-in browser context for a seeded user. */
export const signedIn = (browser: Browser, key: string, info: TestInfo): Promise<BrowserContext> =>
  contextFor(browser, seeded(key), info);

/** The allowance the real eligibility route serves this user, or null while the stack has no allowance yet. */
export async function allowanceOf(page: Page): Promise<Record<string, unknown> | null> {
  const token = await readAccessToken(page, STACK_URL);
  const res = await page.request.get(`${STACK_URL}/api/v1/research/deep/eligibility`, {
    headers: { authorization: `Bearer ${token}` },
    failOnStatusCode: false,
  });
  const body = (await res.json().catch(() => null)) as {
    allowance?: Record<string, unknown>;
  } | null;
  return body?.allowance ?? null;
}

export async function pageExists(page: Page, path: string): Promise<boolean> {
  return (
    (await page.request.get(`${STACK_URL}${path}`, { failOnStatusCode: false })).status() === 200
  );
}

export async function expectReadable(page: Page, label: string): Promise<void> {
  await expectNoHorizontalOverflow(page);
  await expect(page.locator('h1').first(), `${label}: one visible h1`).toBeVisible();
}
