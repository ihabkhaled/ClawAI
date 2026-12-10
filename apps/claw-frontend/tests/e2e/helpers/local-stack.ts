import { randomBytes } from 'node:crypto';

import {
  request,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
} from '@playwright/test';

import { AUTH_STORAGE_KEY } from '../../../src/constants/auth.constants';
import { TOUR_STORAGE_KEY_PREFIX } from '../../../src/constants/tour.constants';

import { signInAsWebApp } from './web-session';

/**
 * Throw-away users, plans and roles on the LOCAL stack, made through the real API and removed
 * afterwards. Refuses any other target: these helpers write.
 *
 * Needs ADMIN_EMAIL and ADMIN_PASSWORD (`node --env-file=../../.env`), and
 * PLAYWRIGHT_BASE_URL pointing at the stack (default https://claw.local).
 */
export const STACK_URL = process.env['PLAYWRIGHT_BASE_URL'] ?? 'https://claw.local';

const LOCAL_HOSTS = new Set(['claw.local', 'localhost', '127.0.0.1']);
const LOGIN_RETRIES = 4;
const LOGIN_MAX_WAIT_SECONDS = 75;

export const NO_STACK_CREDENTIALS =
  'Set ADMIN_EMAIL and ADMIN_PASSWORD and point PLAYWRIGHT_BASE_URL at a local stack';

export function isLocalTarget(): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(STACK_URL).hostname);
  } catch {
    return false;
  }
}

export function canRunOnStack(): boolean {
  return (
    isLocalTarget() && Boolean(process.env['ADMIN_EMAIL']) && Boolean(process.env['ADMIN_PASSWORD'])
  );
}

export type Session = {
  accessToken: string;
  user: { id: string };
  /** What signs a browser in: the web app's refresh token is a cookie only the server can set. */
  credentials: { email: string; password: string };
};

/** A throw-away account, with what its sign-in form needs. */
export type CreatedUser = Session;

export type ApiAnswer = {
  status: number;
  data: Record<string, unknown> | null;
  list: unknown[];
  retryAfterSeconds: number;
};

export type LocalStack = {
  tag: string;
  admin: Session;
  call: (token: string | null, method: string, path: string, body?: unknown) => Promise<ApiAnswer>;
  login: (email: string, password: string) => Promise<Session>;
  createPlan: (name: string, extra?: Record<string, unknown>) => Promise<string>;
  createRole: (name: string, permissions: string[]) => Promise<string>;
  /**
   * A throw-away account. `isAdmin` makes an administrator: use it for UI sessions, because the
   * shared local administrator has its own interface language and preferences.
   */
  createUser: (
    name: string,
    options?: { planId?: string; roleId?: string; isAdmin?: boolean },
  ) => Promise<CreatedUser>;
  dispose: () => Promise<string>;
};

async function apiCall(
  api: APIRequestContext,
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiAnswer> {
  const response = await api.fetch(`${STACK_URL}/api/v1${path}`, {
    method,
    headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { data: body }),
  });
  const parsed: unknown = await response.json().catch(() => null);
  return {
    status: response.status(),
    data: Array.isArray(parsed) ? null : (parsed as Record<string, unknown> | null),
    list: Array.isArray(parsed) ? parsed : [],
    retryAfterSeconds: Number(response.headers()['retry-after'] ?? 0),
  };
}

function readSession(answer: ApiAnswer, credentials: Session['credentials']): Session {
  const tokens = answer.data?.['tokens'] as { accessToken: string } | undefined;
  const user = answer.data?.['user'] as Session['user'] | undefined;
  if (tokens === undefined || user === undefined) {
    throw new Error(`login failed with status ${String(answer.status)}`);
  }
  return { accessToken: tokens.accessToken, user, credentials };
}

function requireId(answer: ApiAnswer, what: string): string {
  const id = answer.data?.['id'];
  if (typeof id !== 'string') {
    throw new Error(
      `${what} failed with status ${String(answer.status)}: ${JSON.stringify(answer.data)}`,
    );
  }
  return id;
}

export async function openLocalStack(): Promise<LocalStack> {
  if (!canRunOnStack()) {
    throw new Error(NO_STACK_CREDENTIALS);
  }
  const api = await request.newContext({ ignoreHTTPSErrors: true });
  const call: LocalStack['call'] = (token, method, path, body) =>
    apiCall(api, token, method, path, body);
  // Sign-in is rate limited: wait as long as the server asks (bounded) instead of failing.
  const login: LocalStack['login'] = async (email, password) => {
    let answer = await call(null, 'POST', '/auth/login', { email, password });
    for (let attempt = 0; attempt < LOGIN_RETRIES && answer.status === 429; attempt += 1) {
      const seconds = Math.min(answer.retryAfterSeconds || 30, LOGIN_MAX_WAIT_SECONDS);
      await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
      answer = await call(null, 'POST', '/auth/login', { email, password });
    }
    return readSession(answer, { email, password });
  };
  const admin = await login(process.env['ADMIN_EMAIL'] ?? '', process.env['ADMIN_PASSWORD'] ?? '');
  const tag = randomBytes(3).toString('hex');
  const password = `Qa-${randomBytes(12).toString('base64url')}9a!`;
  const users: string[] = [];
  const roles: string[] = [];
  const plans: string[] = [];
  const asAdmin = (method: string, path: string, body?: unknown): Promise<ApiAnswer> =>
    call(admin.accessToken, method, path, body);

  return {
    tag,
    admin,
    call,
    login,
    createPlan: async (name, extra = {}) => {
      const created = await asAdmin('POST', '/admin/plans', {
        name: `QA screens ${name} ${tag}`,
        slug: `qa-screens-${name}-${tag}`,
        dailyTokenQuota: 1000,
        isPublic: false,
        ...extra,
      });
      const id = requireId(created, `create plan ${name}`);
      plans.push(id);
      return id;
    },
    createRole: async (name, permissions) => {
      const created = await asAdmin('POST', '/admin/roles', {
        slug: `QA_SCREENS_${name}_${tag}`.toUpperCase(),
        name: `qa-screens ${name} ${tag}`,
        permissions,
      });
      const id = requireId(created, `create role ${name}`);
      roles.push(id);
      return id;
    },
    createUser: async (name, options = {}) => {
      const username = `qa-screens-${name}-${tag}`;
      const email = `${username}@claw.local`;
      const created = await asAdmin('POST', '/users', {
        email,
        username,
        password,
        ...(options.roleId === undefined
          ? { role: options.isAdmin === true ? 'ADMIN' : 'USER' }
          : { roleId: options.roleId }),
      });
      const id = requireId(created, `create user ${name}`);
      users.push(id);
      if (options.planId !== undefined) {
        const assigned = await asAdmin('POST', `/admin/plans/users/${id}/assign`, {
          planId: options.planId,
          durationMonths: 1,
          grantReason: 'qa-screens browser test',
        });
        if (assigned.status >= 300) {
          throw new Error(`assign plan to ${name} failed with status ${String(assigned.status)}`);
        }
      }
      // An account an administrator made must change its password before any portal page opens.
      // The change keeps this session, so one sign-in per account is enough.
      const session = await login(email, password);
      const rotated = await call(session.accessToken, 'PATCH', '/users/me/password', {
        currentPassword: password,
        newPassword: `${password}r2`,
      });
      if (rotated.status >= 300) {
        throw new Error(`password change of ${name} failed with status ${String(rotated.status)}`);
      }
      return {
        ...session,
        user: { ...session.user, mustChangePassword: false },
        credentials: { email, password: `${password}r2` },
      };
    },
    // The API deactivates a user and retires a plan; it has no hard delete.
    dispose: async () => {
      const failures: string[] = [];
      const expectOk = async (what: string, answer: Promise<ApiAnswer>): Promise<void> => {
        const { status } = await answer;
        if (status >= 300) {
          failures.push(`${what}=${String(status)}`);
        }
      };
      for (const id of users) {
        await expectOk('role-reset', asAdmin('PATCH', `/users/${id}/role`, { role: 'USER' }));
        await expectOk('user', asAdmin('DELETE', `/users/${id}`));
      }
      for (const id of roles) {
        await expectOk('role', asAdmin('DELETE', `/admin/roles/${id}`));
      }
      if (plans.length > 0) {
        const all = await asAdmin('GET', '/admin/plans');
        const free = (all.list as { id: string; slug: string }[]).find((p) => p.slug === 'free');
        for (const id of plans) {
          await expectOk(
            'plan',
            asAdmin('DELETE', `/admin/plans/${id}`, { replacementPlanId: free?.id }),
          );
        }
      }
      await api.dispose();
      const summary = `users=${String(users.length)} roles=${String(roles.length)} plans=${String(plans.length)}`;
      if (failures.length > 0) {
        throw new Error(`cleanup incomplete (${summary}): ${failures.join(', ')}`);
      }
      return summary;
    },
  };
}

/**
 * A browser context already signed in as `session`, with product tours switched off so no overlay
 * covers the screen under test. Sign-in is rate limited, so a session is made once per spec file.
 */
export async function openSignedInContext(
  browser: Browser,
  session: Session,
  viewport: { width: number; height: number } = { width: 1280, height: 900 },
  device: Pick<BrowserContextOptions, 'hasTouch' | 'isMobile'> = {},
): Promise<BrowserContext> {
  // Its own sign-in, so two contexts never share one refresh cookie.
  const cookies = await signInAsWebApp(STACK_URL, session.credentials);
  return browser.newContext({
    ...device,
    baseURL: STACK_URL,
    ignoreHTTPSErrors: true,
    viewport,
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
                  user: session.user,
                  isAuthenticated: true,
                  persistent: true,
                  signedInAt: Date.now(),
                },
                version: 0,
              }),
            },
            {
              name: `${TOUR_STORAGE_KEY_PREFIX}:${session.user.id}`,
              value: JSON.stringify({ completed: {}, dismissedOffers: {}, offersDisabled: true }),
            },
          ],
        },
      ],
    },
  });
}
