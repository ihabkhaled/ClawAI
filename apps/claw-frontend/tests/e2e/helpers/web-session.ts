import { request, type BrowserContext, type Page } from '@playwright/test';

import {
  WEB_SESSION_HEADERS,
  WEB_SESSION_REFRESH_PATH,
} from '../../../src/constants/auth.constants';

type Cookies = Awaited<ReturnType<BrowserContext['cookies']>>;

// nginx allows 12 sign-ins a minute (burst 10) and a spec signs in once per screen size, so a 429
// is waited out. Bounded: the longer auth-service lockout still fails the test.
const SIGN_IN_RETRIES = 10;
const SIGN_IN_RETRY_MS = 6_000;

/** The headers auth-service requires of the web app: its own origin and the custom header. */
function webAppHeaders(base: string): Record<string, string> {
  return { ...WEB_SESSION_HEADERS, Origin: new URL(base).origin };
}

/** Signs in the way the web app does and returns the cookies, the HttpOnly refresh cookie included. */
export async function signInAsWebApp(
  base: string,
  credentials: { email: string; password: string },
): Promise<Cookies> {
  const api = await request.newContext({ ignoreHTTPSErrors: true });
  try {
    const signIn = () =>
      api.post(`${base}/api/v1/auth/login`, {
        headers: webAppHeaders(base),
        data: { ...credentials, clientKind: 'WEB' },
      });
    let response = await signIn();
    for (let retry = 0; response.status() === 429 && retry < SIGN_IN_RETRIES; retry += 1) {
      await new Promise((resolve) => setTimeout(resolve, SIGN_IN_RETRY_MS));
      response = await signIn();
    }
    if (!response.ok()) {
      throw new Error(`web sign-in failed with status ${String(response.status())}`);
    }
    return (await api.storageState()).cookies;
  } finally {
    await api.dispose();
  }
}

/**
 * An access token for API calls made beside the page. The app keeps its own in memory only, so this
 * asks for one with the page's refresh cookie; the page keeps working with the rotated cookie.
 */
export async function readAccessToken(page: Page, base: string): Promise<string> {
  const response = await page.request.post(`${base}/api/v1${WEB_SESSION_REFRESH_PATH}`, {
    headers: webAppHeaders(base),
  });
  const body = (await response.json().catch(() => null)) as {
    tokens?: { accessToken?: string };
  } | null;
  const token = body?.tokens?.accessToken;
  if (!response.ok() || token === undefined) {
    throw new Error(`not signed in (status ${String(response.status())})`);
  }
  return token;
}
