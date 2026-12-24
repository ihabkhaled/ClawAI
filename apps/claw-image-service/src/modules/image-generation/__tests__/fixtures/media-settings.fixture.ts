import { vi } from 'vitest';

import { MEDIA_SETTING_KEYS } from '../../../tunable-settings/constants/media-setting-keys.constants';
import type { MediaSettingsService } from '../../../tunable-settings/services/media-settings.service';

/**
 * The registry defaults a picture obeys: longest side 2048, four reference pictures in all, and
 * both switches on.
 */
const PICTURE_DEFAULTS: Readonly<Record<string, number | boolean>> = {
  [MEDIA_SETTING_KEYS.imageMaxSide]: 2_048,
  [MEDIA_SETTING_KEYS.imageReferenceMax]: 4,
  [MEDIA_SETTING_KEYS.enabled]: true,
  [MEDIA_SETTING_KEYS.imageEnabled]: true,
};

/**
 * A `MediaSettingsService` stand-in for a hand-built picture service or manager: the picture
 * numbers and switches at their registry defaults, with any of them overridden by key. A key it
 * does not know throws, so a spec cannot pass by reading a value nobody set.
 */
export const mediaSettingsStub = (
  overrides: Readonly<Record<string, number | boolean>> = {},
): MediaSettingsService => {
  const values = { ...PICTURE_DEFAULTS, ...overrides };
  const read = (key: string): number | boolean => {
    const value = Object.entries(values).find(([name]) => name === key)?.[1];
    if (value === undefined) {
      throw new Error(`mediaSettingsStub: no value for ${key}`);
    }
    return value;
  };
  return {
    readMediaNumber: vi.fn(read),
    readMediaFlag: vi.fn(read),
  } as unknown as MediaSettingsService;
};
