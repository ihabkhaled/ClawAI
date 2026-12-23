import type { Browser, BrowserContext, BrowserContextOptions } from '@playwright/test';

import { AUTH_STORAGE_KEY } from '../../../src/constants/auth.constants';
import { LOCALE_PREFERENCE_COOKIE } from '../../../src/constants/locale-routing.constants';
import { TOUR_STORAGE_KEY_PREFIX } from '../../../src/constants/tour.constants';

import type { ApiAnswer, CreatedUser, LocalStack } from './local-stack';

/**
 * The same shapes as `local-stack.ts`, answered by the fake API of `scripts/qa/deep-research-browser` (headless
 * Linux lane, `scripts/qa/connections-browser/run.sh`). No real account, no real service: an "account" is a
 * `fake-session` cookie (`ROLE|LANGUAGE|APPEARANCE`) that the fake API reads on every request.
 */
export const FAKE_API = process.env['DR_BROWSER_API'] ?? 'http://127.0.0.1:3211';
export const FAKE_WEB = process.env['DR_BROWSER_WEB'] ?? 'http://127.0.0.1:3210';

const ORDINARY_USER_PERMISSIONS = [
  'CHAT_USE',
  'CHAT_READ_OWN',
  'MODEL_USE_ALLOWED',
  'COMPARE_USE',
  'CONSENSUS_MODE_USE',
  'ESCALATION_CHAIN_USE',
  'BEST_OF_N_USE',
  'PIPELINE_LAB_USE',
  'TASK_DECOMPOSER_USE',
  'REPAIR_LAB_USE',
  'VERIFIER_USE',
  'COST_ENSEMBLE_USE',
  'ROLE_PACK_USE',
  'RESEARCH_USE',
  'PLUGINS_USE',
];

export type SessionPreferences = { language?: string; appearance?: string };

async function fakeCall(
  method: string,
  path: string,
  body?: unknown,
  cookie?: string,
): Promise<ApiAnswer> {
  const response = await fetch(`${FAKE_API}/api/v1${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(cookie === undefined ? {} : { cookie }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const parsed: unknown = await response.json().catch(() => null);
  return {
    status: response.status,
    data: Array.isArray(parsed) ? null : (parsed as Record<string, unknown> | null),
    list: Array.isArray(parsed) ? parsed : [],
    retryAfterSeconds: 0,
  };
}

const sessionCookie = (role: string, preferences: SessionPreferences): string =>
  `fake-session=${encodeURIComponent(`${role}|${preferences.language ?? 'EN'}|${preferences.appearance ?? 'LIGHT'}`)}`;

function sessionOf(role: 'ADMIN' | 'USER', email: string): CreatedUser {
  return {
    accessToken: 'fake-access-token',
    user: { id: role === 'ADMIN' ? 'user-admin' : 'user-normal' },
    credentials: { email, password: role },
  };
}

export async function openFakeStack(): Promise<LocalStack> {
  await fakeCall('POST', '/__fake/reset');
  // An ordinary account may use chat, Compare, the labs and platforms; the default fake user only has RESEARCH_USE.
  await fakeCall('POST', '/__fake/state', {
    patch: { userPermissions: ORDINARY_USER_PERMISSIONS },
  });
  const fail = (what: string): never => {
    throw new Error(`${what} is not available in the fake stack`);
  };
  return {
    tag: 'fake',
    admin: sessionOf('ADMIN', 'admin@example.test'),
    call: (_token, method, path, body) => fakeCall(method, path, body),
    login: () => Promise.resolve(sessionOf('USER', 'person@example.test')),
    createPlan: () => Promise.resolve(fail('createPlan')),
    createRole: () => Promise.resolve(fail('createRole')),
    createUser: (name, options = {}) =>
      Promise.resolve(
        sessionOf(options.isAdmin === true ? 'ADMIN' : 'USER', `${name}@example.test`),
      ),
    dispose: async () => {
      await fakeCall('POST', '/__fake/reset');
      return 'fake stack reset';
    },
  };
}

/** A browser context signed in as the fake account: auth state, tours off, the session cookie and the locale cookie. */
export async function openFakeContext(
  browser: Browser,
  session: CreatedUser,
  viewport: { width: number; height: number },
  device: Pick<BrowserContextOptions, 'hasTouch' | 'isMobile'> = {},
  preferences: SessionPreferences & Pick<BrowserContextOptions, 'colorScheme'> = {},
): Promise<BrowserContext> {
  const role = session.credentials.password === 'ADMIN' ? 'ADMIN' : 'USER';
  const profile = (await (
    await fetch(`${FAKE_API}/api/v1/auth/me`, {
      headers: { cookie: sessionCookie(role, preferences) },
    })
  ).json()) as Record<string, unknown>;
  const host = new URL(FAKE_WEB).hostname;
  const language = (preferences.language ?? 'EN').toLowerCase();
  return browser.newContext({
    ...device,
    baseURL: FAKE_WEB,
    viewport,
    ...(preferences.colorScheme === undefined ? {} : { colorScheme: preferences.colorScheme }),
    storageState: {
      cookies: [
        {
          name: 'fake-session',
          value: encodeURIComponent(
            `${role}|${preferences.language ?? 'EN'}|${preferences.appearance ?? 'LIGHT'}`,
          ),
          domain: host,
          path: '/',
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: 'Lax',
        },
        {
          name: LOCALE_PREFERENCE_COOKIE,
          value: language,
          domain: host,
          path: '/',
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: 'Lax',
        },
      ],
      origins: [
        {
          origin: new URL(FAKE_WEB).origin,
          localStorage: [
            {
              name: AUTH_STORAGE_KEY,
              value: JSON.stringify({
                state: {
                  user: profile,
                  isAuthenticated: true,
                  persistent: true,
                  signedInAt: Date.now(),
                },
                version: 0,
              }),
            },
            {
              name: `${TOUR_STORAGE_KEY_PREFIX}:${String(profile['id'])}`,
              value: JSON.stringify({ completed: {}, dismissedOffers: {}, offersDisabled: true }),
            },
          ],
        },
      ],
    },
  });
}
