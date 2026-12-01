import type { Page } from '@playwright/test';

const SETTLE_TIMEOUT_MS = 15_000;

/**
 * Lets late requests finish. Bounded and best effort: portal pages poll, and the dev server keeps
 * a connection open, so the network may never be fully idle. Never the only proof of anything:
 * assert a ready element first.
 */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined);
}

/** Resolves when the account's access answer has arrived. Register before navigating. */
export function waitForEntitlements(page: Page): Promise<unknown> {
  return page.waitForResponse((response) => response.url().includes('/auth/me/entitlements'), {
    timeout: 120_000,
  });
}
