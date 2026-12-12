import { describe, expect, it } from 'vitest';

import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import { isWithinReuseGrace } from '../refresh-reuse.utility';

describe('isWithinReuseGrace', () => {
  const usedAt = new Date('2026-09-19T12:00:00.000Z');
  const at = (ms: number): Date => new Date(usedAt.getTime() + ms);
  const grace = authSettingsRegistry.settings.refreshReuseGraceMs;

  it.each([
    [0, true],
    [grace.default, true],
    [grace.default + 1, false],
    [24 * 60 * 60 * 1000, false],
    // A clock that reads earlier than the recorded use is not a grace pass.
    [-1, false],
  ])('%i ms after use, with the default grace → %s', (elapsed, expected) => {
    expect(isWithinReuseGrace(usedAt, at(elapsed), grace.default)).toBe(expected);
  });

  it('keeps the value the code had before the setting existed: half a minute', () => {
    expect(grace.default).toBe(30_000);
  });

  it('takes the window from the caller, so a changed setting moves the edge', () => {
    expect(isWithinReuseGrace(usedAt, at(45_000), 60_000)).toBe(true);
    expect(isWithinReuseGrace(usedAt, at(45_000), 30_000)).toBe(false);
    expect(isWithinReuseGrace(usedAt, at(1), 0)).toBe(false);
  });

  it('stays short: the setting cannot be raised past five minutes of overlap', () => {
    expect(grace.max).toBe(300_000);
  });
});
