import { validateValue } from '@claw/shared-settings';

import { AUDIO_SETTING_KEYS } from '../../../audio-generation/constants/audio-setting-keys.constants';
import { MEDIA_SETTING_KEYS } from '../../constants/media-setting-keys.constants';
import { mediaSettings } from '../media.settings';

function definition(key: string) {
  const found = mediaSettings.get(key);
  if (found === undefined) throw new Error(`no definition for ${key}`);
  return found;
}

describe('media settings registry', () => {
  it('defines every key of the key list, and nothing else', () => {
    expect([...mediaSettings.keys()].sort()).toEqual(
      [...Object.values(MEDIA_SETTING_KEYS), ...Object.values(AUDIO_SETTING_KEYS)].sort(),
    );
  });

  it('keeps every key inside the media scope', () => {
    for (const key of mediaSettings.keys()) expect(key.startsWith('media.')).toBe(true);
  });

  it('seeds the owner answers of 2026-12-24', () => {
    expect(definition(MEDIA_SETTING_KEYS.videoMaxSeconds)).toMatchObject({
      default: 60,
      min: 5,
      max: 600,
    });
    expect(definition(MEDIA_SETTING_KEYS.videoDefaultSeconds).default).toBe(15);
    expect(definition(MEDIA_SETTING_KEYS.videoFilmedEnabled).default).toBe(true);
    expect(definition(MEDIA_SETTING_KEYS.videoMotionEnabled).default).toBe(true);
  });

  it("seeds what is not built yet OFF, and what exists today at today's value", () => {
    expect(definition(MEDIA_SETTING_KEYS.checkEnabled).default).toBe(false);
    expect(definition(MEDIA_SETTING_KEYS.openrouterVideoEnabled).default).toBe(false);
    expect(definition(MEDIA_SETTING_KEYS.videoPollSeconds).default).toBe(8);
    expect(definition(MEDIA_SETTING_KEYS.openrouterVideoMaxBytes).default).toBe(41_943_040);
    expect(definition(MEDIA_SETTING_KEYS.openrouterVideoStartSeconds).default).toBe(60);
    expect(definition(MEDIA_SETTING_KEYS.openrouterVideoPollSeconds).default).toBe(30);
    expect(definition(MEDIA_SETTING_KEYS.openrouterVideoDownloadSeconds).default).toBe(180);
    expect(definition(MEDIA_SETTING_KEYS.videoShotTimeoutMinutes).default).toBe(9);
    expect(definition(MEDIA_SETTING_KEYS.videoShotTimeoutMinutes).max).toBe(9);
    expect(definition(MEDIA_SETTING_KEYS.speechMaxLetters).default).toBe(4_096);
    expect(definition(MEDIA_SETTING_KEYS.musicMaxSeconds).default).toBe(30);
  });

  it('seeds the numbers that were constants at their old values', () => {
    const KEY = MEDIA_SETTING_KEYS;
    const expected = [
      [KEY.safetyConnectorTimeoutSeconds, 10, 2, 60],
      [KEY.safetyCacheMaxEntries, 2_000, 100, 20_000],
      [KEY.safetyCacheTtlMinutes, 60, 1, 1_440],
      [KEY.checkTimeoutSeconds, 30, 5, 120],
      [KEY.checkMaxInputBytes, 5 * 1024 * 1024, 262_144, 20_971_520],
      [KEY.videoRefundTimeoutSeconds, 15, 5, 60],
      [KEY.videoFadeMs, 300, 0, 1_000],
    ] as const;
    for (const [key, value, min, max] of expected) {
      expect(definition(key)).toMatchObject({ default: value, min, max });
    }
  });

  it('keeps every default inside its own bounds', () => {
    for (const setting of mediaSettings.definitions) {
      expect(validateValue(setting, setting.default).ok).toBe(true);
    }
  });

  it('refuses a value past the largest, never clamps it', () => {
    const longest = definition(MEDIA_SETTING_KEYS.videoMaxSeconds);
    expect(validateValue(longest, 601).ok).toBe(false);
    expect(validateValue(longest, 600).ok).toBe(true);
    expect(validateValue(longest, 4).ok).toBe(false);
  });

  it('allows only the listed video heights', () => {
    const height = definition(MEDIA_SETTING_KEYS.videoMaxHeight);
    expect(validateValue(height, '1080').ok).toBe(true);
    expect(validateValue(height, '900').ok).toBe(false);
  });

  it('refuses a default seconds above the longest', () => {
    const relation = mediaSettings.relations.find(
      ({ left, right }) =>
        left === MEDIA_SETTING_KEYS.videoDefaultSeconds &&
        right === MEDIA_SETTING_KEYS.videoMaxSeconds,
    );
    expect(relation).toBeDefined();
  });
});
