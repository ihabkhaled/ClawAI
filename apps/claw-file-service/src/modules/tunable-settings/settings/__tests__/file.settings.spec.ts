import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING } from '../../../files/constants/chunked-upload.constants';
import { fileSettingsRegistry } from '../file.settings';

describe('file settings registry', () => {
  const { settings } = fileSettingsRegistry;

  // The behaviour must not change on deploy: the default is the number the code used before.
  it('defaults the open-session cap to the old CHUNKED_UPLOAD_MAX_OPEN_SESSIONS_PER_USER = 10', () => {
    expect(settings.chunkedUploadMaxOpenSessionsPerUser.default).toBe(10);
    expect(CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING).toBe(10);
  });

  it('pins the open-session cap: 2 - 10 in steps of 1, the maximum equals the default (tighten only)', () => {
    const cap = settings.chunkedUploadMaxOpenSessionsPerUser;
    expect([cap.min, cap.max, cap.step]).toEqual([2, 10, 1]);
    expect(cap.max).toBe(cap.default);
    expect(cap.unit).toBe('count');
    expect(cap.group).toBe('Anti-abuse');
    expect(cap.danger).toBe(SettingDanger.Caution);
    expect(cap.failMode).toBe(SettingFailMode.Default);
    expect(cap.appliesAt).toBe(SettingAppliesAt.Live);
  });

  it('keeps every key under the file scope with a unit, description and group', () => {
    expect(fileSettingsRegistry.definitions).toHaveLength(1);
    for (const definition of fileSettingsRegistry.definitions) {
      expect(definition.key.startsWith('file.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });

  it.each([
    ['one session (a composer could not attach two files)', 1],
    ['zero', 0],
    ['above the old constant, which would loosen the unscanned-bytes bound', 11],
    ['a negative number', -1],
    ['a fraction', 2.5],
  ])('refuses %s and never clamps it', (_label, value) => {
    expect(validateValue(settings.chunkedUploadMaxOpenSessionsPerUser, value).ok).toBe(false);
  });

  it.each([2, 5, 10])('accepts %i', (value) => {
    expect(validateValue(settings.chunkedUploadMaxOpenSessionsPerUser, value).ok).toBe(true);
  });

  it('holds no key outside the keys a production reader exists for', () => {
    expect([...fileSettingsRegistry.keys()]).toEqual(['file.chunkedUploadMaxOpenSessionsPerUser']);
  });
});
