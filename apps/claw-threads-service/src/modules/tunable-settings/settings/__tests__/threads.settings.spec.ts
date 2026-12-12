import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { FORMAT_PASSES_PER_DAY } from '../../../publication-format/constants/publication-format.constants';
import { ACTIVE_GENERATION_SCAN_LIMIT } from '../../../publications/constants/generation-concurrency.constants';
import { threadsSettingsRegistry } from '../threads.settings';

describe('threads settings registry', () => {
  const { settings } = threadsSettingsRegistry;

  // The behaviour must not change on deploy: every default is the number the code used before.
  it.each([
    // MAX_ACTIVE_GENERATIONS_PER_OWNER = 3 (ADR-176)
    ['maxActiveGenerationsPerOwner', 3],
    // FORMAT_ATTEMPTS_PER_DAY = 10 (ADR-189)
    ['formatAttemptsPerDay', 10],
    // COMMENT_RATE_LIMIT_MAX = 5
    ['commentsPerMinute', 5],
  ] as const)('%s defaults to the value the old constant had', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  it('keeps every key under the threads scope with a unit, description, group and appliesAt', () => {
    expect(threadsSettingsRegistry.definitions).toHaveLength(3);
    for (const definition of threadsSettingsRegistry.definitions) {
      expect(definition.key.startsWith('threads.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(Object.values(SettingAppliesAt)).toContain(definition.appliesAt);
      expect(Object.values(SettingFailMode)).toContain(definition.failMode);
    }
  });

  it('holds no key outside the keys a production reader exists for', () => {
    expect([...threadsSettingsRegistry.keys()].sort()).toEqual([
      'threads.commentsPerMinute',
      'threads.formatAttemptsPerDay',
      'threads.maxActiveGenerationsPerOwner',
    ]);
  });

  it('keeps every default inside its own bounds', () => {
    for (const definition of threadsSettingsRegistry.definitions) {
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });

  // Each of the three is read per request, so Live is true; none may refuse a Thread or a pass when settings are unreadable.
  it('reads all three live and fails each to its default, caution level', () => {
    for (const definition of threadsSettingsRegistry.definitions) {
      expect(definition.appliesAt).toBe(SettingAppliesAt.Live);
      expect(definition.failMode).toBe(SettingFailMode.Default);
      expect(definition.danger).toBe(SettingDanger.Caution);
    }
  });

  it('pins the active generation cap: 1 - 6 in steps of 1, generations, group Generation', () => {
    const cap = settings.maxActiveGenerationsPerOwner;
    expect([cap.min, cap.max, cap.step]).toEqual([1, 6, 1]);
    expect(cap.unit).toBe('generations');
    expect(cap.group).toBe('Generation');
    expect(cap.description).toMatch(/per-owner running cap of the Thread generation service/u);
  });

  // The scan window must reach every active draft, whatever the cap is set to.
  it('keeps the draft scan window above the highest cap the setting allows', () => {
    expect(ACTIVE_GENERATION_SCAN_LIMIT).toBeGreaterThan(settings.maxActiveGenerationsPerOwner.max);
  });

  // ADR-298/299 shape: the default is the maximum, so the number can only make the guard stricter.
  it('makes the format attempts cap tighten-only: the default is the maximum', () => {
    const attempts = settings.formatAttemptsPerDay;
    expect(attempts.max).toBe(attempts.default);
    expect([attempts.min, attempts.max, attempts.step]).toEqual([3, 10, 1]);
    expect(attempts.unit).toBe('attempts');
    expect(attempts.group).toBe('Formatting');
    expect(validateValue(attempts, 11).ok).toBe(false);
    expect(validateValue(attempts, 10).ok).toBe(true);
    expect(attempts.description).toMatch(/per Thread, not per owner/u);
  });

  it('never lets the attempts cap fall below the daily limit of counted passes', () => {
    expect(settings.formatAttemptsPerDay.min).toBeGreaterThanOrEqual(FORMAT_PASSES_PER_DAY);
    expect(validateValue(settings.formatAttemptsPerDay, FORMAT_PASSES_PER_DAY - 1).ok).toBe(false);
  });

  it('pins the comment limit: 1 - 30 a minute in steps of 1', () => {
    const comments = settings.commentsPerMinute;
    expect([comments.min, comments.max, comments.step]).toEqual([1, 30, 1]);
    expect(comments.unit).toBe('count');
    expect(comments.group).toBe('Community');
  });

  it.each([
    ['maxActiveGenerationsPerOwner', 0],
    ['maxActiveGenerationsPerOwner', 7],
    ['formatAttemptsPerDay', 2],
    ['formatAttemptsPerDay', 11],
    ['formatAttemptsPerDay', 100],
    ['commentsPerMinute', 0],
    ['commentsPerMinute', 31],
  ] as const)('refuses %s = %i and never clamps it', (name, value) => {
    expect(validateValue(settings[name], value).ok).toBe(false);
  });
});
