import { MEDIA_SETTING_KEYS as KEY } from '../../tunable-settings/constants/media-setting-keys.constants';
import type { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import { VideoProviderRegistryManager } from '../managers/video-provider-registry.manager';
import { VideoLimitsService } from '../services/video-limits.service';

/** The seeded defaults of the media settings the video code reads. */
const DEFAULTS: Record<string, number | boolean | string> = {
  [KEY.openrouterVideoEnabled]: false,
  [KEY.openrouterVideoMaxBytes]: 41_943_040,
  [KEY.openrouterVideoStartSeconds]: 60,
  [KEY.openrouterVideoPollSeconds]: 30,
  [KEY.openrouterVideoDownloadSeconds]: 180,
  [KEY.videoShapeLandscape]: true,
  [KEY.videoShapePortrait]: true,
  [KEY.videoShapeSquare]: true,
  [KEY.videoMaxSeconds]: 60,
  [KEY.videoDefaultSeconds]: 15,
  [KEY.videoMaxHeight]: '720',
  [KEY.videoDefaultHeight]: '720',
  [KEY.videoPollSeconds]: 8,
  [KEY.videoShotTimeoutMinutes]: 12,
};

/** A stand-in for `MediaSettingsService` that serves the seeded defaults, with overrides. */
export function makeMediaSettings(
  overrides: Record<string, number | boolean | string> = {},
): MediaSettingsService {
  const values = new Map(Object.entries({ ...DEFAULTS, ...overrides }));
  const read = (key: string): number | boolean | string => {
    const value = values.get(key);
    if (value === undefined) {
      throw new Error(`test settings: no value for ${key}`);
    }
    return value;
  };
  return {
    readMediaSetting: read,
    readMediaNumber: (key: string) => Number(read(key)),
    readMediaFlag: (key: string) => read(key) === true,
    readMediaText: (key: string) => String(read(key)),
  } as unknown as MediaSettingsService;
}

/** The real registry and limits services over the stand-in settings. */
export function makeVideoLimits(overrides: Record<string, number | boolean | string> = {}): {
  settings: MediaSettingsService;
  registry: VideoProviderRegistryManager;
  limits: VideoLimitsService;
} {
  const settings = makeMediaSettings(overrides);
  const registry = new VideoProviderRegistryManager(settings);
  return { settings, registry, limits: new VideoLimitsService(settings, registry) };
}
