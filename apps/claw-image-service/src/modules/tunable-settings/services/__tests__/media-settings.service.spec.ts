import type { CachedSettingsReader } from '@claw/shared-settings';

import { MEDIA_SETTING_KEYS } from '../../constants/media-setting-keys.constants';
import { MediaSettingsService } from '../media-settings.service';

function serviceReturning(value: unknown): MediaSettingsService {
  const reader = { get: () => value } as unknown as CachedSettingsReader;
  return new MediaSettingsService(reader);
}

describe('MediaSettingsService', () => {
  it('returns what the reader holds', () => {
    expect(serviceReturning(60).readMediaSetting(MEDIA_SETTING_KEYS.videoMaxSeconds)).toBe(60);
    expect(serviceReturning(60).readMediaNumber(MEDIA_SETTING_KEYS.videoMaxSeconds)).toBe(60);
    expect(serviceReturning(true).readMediaFlag(MEDIA_SETTING_KEYS.enabled)).toBe(true);
    expect(serviceReturning('720').readMediaText(MEDIA_SETTING_KEYS.videoMaxHeight)).toBe('720');
  });

  it('refuses a value of the wrong kind instead of passing it on', () => {
    expect(() =>
      serviceReturning(true).readMediaNumber(MEDIA_SETTING_KEYS.videoMaxSeconds),
    ).toThrow(TypeError);
    expect(() => serviceReturning(1).readMediaFlag(MEDIA_SETTING_KEYS.enabled)).toThrow(TypeError);
    expect(() => serviceReturning(1).readMediaText(MEDIA_SETTING_KEYS.videoMaxHeight)).toThrow(
      TypeError,
    );
  });
});
