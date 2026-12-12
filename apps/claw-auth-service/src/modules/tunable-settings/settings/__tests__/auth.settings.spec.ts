import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { authSettingsRegistry } from '../auth.settings';

describe('auth settings registry', () => {
  const { settings } = authSettingsRegistry;

  // The behaviour must not change on deploy: every default is the number the code used before.
  it.each([
    ['refreshReuseGraceMs', 30_000],
    ['sessionOnlyRefreshTtlSeconds', 12 * 60 * 60],
    ['pushMaxSubscriptionsPerUser', 10],
    ['githubReadTimeoutMs', 8_000],
  ] as const)('%s defaults to the value the old constant had', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  it('keeps every key under the auth scope with a unit, description, group and appliesAt', () => {
    expect(authSettingsRegistry.definitions).toHaveLength(4);
    for (const definition of authSettingsRegistry.definitions) {
      expect(definition.key.startsWith('auth.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(Object.values(SettingAppliesAt)).toContain(definition.appliesAt);
      expect(definition.failMode).toBe(SettingFailMode.Default);
    }
  });

  it('marks the refresh grace dangerous and the session-only lifetime as caution', () => {
    expect(settings.refreshReuseGraceMs.danger).toBe(SettingDanger.Dangerous);
    expect(settings.sessionOnlyRefreshTtlSeconds.danger).toBe(SettingDanger.Caution);
  });

  it('states the bounds of the grace (0 to 5 minutes) and of the lifetime (1 hour to 30 days)', () => {
    expect([settings.refreshReuseGraceMs.min, settings.refreshReuseGraceMs.max]).toEqual([
      0, 300_000,
    ]);
    expect([
      settings.sessionOnlyRefreshTtlSeconds.min,
      settings.sessionOnlyRefreshTtlSeconds.max,
    ]).toEqual([3_600, 2_592_000]);
  });

  it.each([
    ['refreshReuseGraceMs', 300_001],
    ['refreshReuseGraceMs', -1],
    ['sessionOnlyRefreshTtlSeconds', 3_599],
    ['sessionOnlyRefreshTtlSeconds', 2_592_001],
    ['pushMaxSubscriptionsPerUser', 0],
    ['githubReadTimeoutMs', 999],
  ] as const)('refuses %s = %i and never clamps it', (name, value) => {
    const result = validateValue(settings[name], value);
    expect(result.ok).toBe(false);
  });
});
