import type { Browser, BrowserContext, BrowserContextOptions } from '@playwright/test';

import { openFakeContext, openFakeStack, type SessionPreferences } from './fake-stack';
import * as real from './local-stack';

/**
 * Where the platform-connections specs sign in: the LOCAL stack (as before), or, with PLUGIN_E2E_FAKE=1, the
 * fake API of the headless Linux lane (`scripts/qa/connections-browser/run.sh`). The specs mock every plugin
 * route themselves, so only sign-in, one thread and the page shell come from here.
 */
export type { CreatedUser, LocalStack } from './local-stack';
export const FAKE = process.env['PLUGIN_E2E_FAKE'] === '1';
export const NO_STACK_CREDENTIALS = real.NO_STACK_CREDENTIALS;
export const canRunOnStack = (): boolean => FAKE || real.canRunOnStack();
export const openLocalStack = (): ReturnType<typeof real.openLocalStack> =>
  FAKE ? openFakeStack() : real.openLocalStack();

export type ContextPreferences = SessionPreferences & Pick<BrowserContextOptions, 'colorScheme'>;

export function openSignedInContext(
  browser: Browser,
  session: real.CreatedUser,
  viewport: { width: number; height: number } = { width: 1280, height: 900 },
  device: Pick<BrowserContextOptions, 'hasTouch' | 'isMobile'> = {},
  preferences: ContextPreferences = {},
): Promise<BrowserContext> {
  return FAKE
    ? openFakeContext(browser, session, viewport, device, preferences)
    : real.openSignedInContext(browser, session, viewport, device);
}
