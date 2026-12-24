import type { BrowserContext, Route } from '@playwright/test';

/** Pieces both platform-connection specs (and the matrix spec) share: the provider's address, JSON answers, the sign-in tab. */
export const PROVIDER_HOST = 'login.fake-vendor.example.com';
export const AUTHORIZE_URL = `https://${PROVIDER_HOST}/authorize?client_id=fake-client-0001&state=fake-state-0001`;

export const json = (route: Route, body: unknown, status = 200): Promise<void> =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** The sign-in tab: answered here, so the test can see which address the click opened. */
export async function answerSignInTab(context: BrowserContext, opened: string[]): Promise<void> {
  await context.route(`https://${PROVIDER_HOST}/**`, (route) => {
    opened.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Fake provider</title><p>Sign in (test double)</p>',
    });
  });
}
