import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { threadGenerationSettingsRegistry } from '../thread-generation.settings';

describe('thread-generation settings registry', () => {
  const { settings } = threadGenerationSettingsRegistry;

  // The behaviour must not change on deploy: the default is the number the code used before.
  it('defaults ownerMaxRunning to the value GENERATION_OWNER_MAX_RUNNING had (2)', () => {
    expect(settings.ownerMaxRunning.default).toBe(2);
  });

  it('pins ownerMaxRunning: 1 - 3 in steps of 1, generations, Generation group, dangerous, live, default on failure', () => {
    const cap = settings.ownerMaxRunning;
    expect([cap.min, cap.max, cap.step]).toEqual([1, 3, 1]);
    expect(cap.key).toBe('thread-generation.ownerMaxRunning');
    expect(cap.unit).toBe('generations');
    expect(cap.group).toBe('Generation');
    expect(cap.danger).toBe(SettingDanger.Dangerous);
    expect(cap.appliesAt).toBe(SettingAppliesAt.Live);
    expect(cap.failMode).toBe(SettingFailMode.Default);
  });

  it('keeps the default inside the bounds and refuses 0 and 4 instead of clamping them', () => {
    expect(validateValue(settings.ownerMaxRunning, settings.ownerMaxRunning.default).ok).toBe(true);
    expect(validateValue(settings.ownerMaxRunning, 1).ok).toBe(true);
    expect(validateValue(settings.ownerMaxRunning, 3).ok).toBe(true);
    expect(validateValue(settings.ownerMaxRunning, 0).ok).toBe(false);
    expect(validateValue(settings.ownerMaxRunning, 4).ok).toBe(false);
    expect(validateValue(settings.ownerMaxRunning, 1.5).ok).toBe(false);
  });

  it('describes what, effect and who is affected in plain words', () => {
    const { description } = settings.ownerMaxRunning;
    expect(description.length).toBeGreaterThan(100);
    expect(description).toContain('running');
    expect(description).toContain('never stops a job that is already running');
    expect(description.length).toBeLessThanOrEqual(500);
  });

  it('holds exactly one key, under the thread-generation scope', () => {
    expect([...threadGenerationSettingsRegistry.keys()]).toEqual([
      'thread-generation.ownerMaxRunning',
    ]);
    expect(threadGenerationSettingsRegistry.definitions).toHaveLength(1);
  });
});
