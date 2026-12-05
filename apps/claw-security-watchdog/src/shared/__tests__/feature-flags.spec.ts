import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('feature-flags', () => {
  const originalValue = process.env['WATCHDOG_AUTO_ACTION_ENABLED'];

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    if (originalValue === undefined) {
      delete process.env['WATCHDOG_AUTO_ACTION_ENABLED'];
    } else {
      process.env['WATCHDOG_AUTO_ACTION_ENABLED'] = originalValue;
    }
  });

  it('defaults to false when the env var is unset — auto-action must opt in, never opt out', async () => {
    delete process.env['WATCHDOG_AUTO_ACTION_ENABLED'];
    const { WATCHDOG_AUTO_ACTION_ENABLED } = await import('../feature-flags.js');
    expect(WATCHDOG_AUTO_ACTION_ENABLED).toBe(false);
  });

  it('stays false for any value other than the literal string "true"', async () => {
    process.env['WATCHDOG_AUTO_ACTION_ENABLED'] = '1';
    const { WATCHDOG_AUTO_ACTION_ENABLED } = await import('../feature-flags.js');
    expect(WATCHDOG_AUTO_ACTION_ENABLED).toBe(false);
  });

  it('is true only when explicitly set to "true"', async () => {
    process.env['WATCHDOG_AUTO_ACTION_ENABLED'] = 'true';
    const { WATCHDOG_AUTO_ACTION_ENABLED } = await import('../feature-flags.js');
    expect(WATCHDOG_AUTO_ACTION_ENABLED).toBe(true);
  });
});
