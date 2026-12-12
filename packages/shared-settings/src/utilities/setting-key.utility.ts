import {
  SETTING_KEY_MAX_LENGTH,
  SETTING_KEY_MAX_SEGMENTS,
  SETTING_NAME_SEGMENT_PATTERN,
  SETTING_SCOPE_PATTERN,
} from '../constants/setting.constants';

export function isValidSettingScope(scope: string): boolean {
  return SETTING_SCOPE_PATTERN.test(scope);
}

/** `<scope>.<name>[.<more>]`: a lowercase scope, then one to three name parts. */
export function isValidSettingKey(key: string): boolean {
  if (key.length === 0 || key.length > SETTING_KEY_MAX_LENGTH) {
    return false;
  }
  const parts = key.split('.');
  const [scope, ...names] = parts;
  return (
    scope !== undefined &&
    parts.length >= 2 &&
    parts.length <= SETTING_KEY_MAX_SEGMENTS &&
    isValidSettingScope(scope) &&
    names.every((name) => SETTING_NAME_SEGMENT_PATTERN.test(name))
  );
}

/** The scope a key belongs to, or null when the key has no dot. */
export function settingKeyScope(key: string): string | null {
  const dot = key.indexOf('.');
  return dot > 0 ? key.slice(0, dot) : null;
}
