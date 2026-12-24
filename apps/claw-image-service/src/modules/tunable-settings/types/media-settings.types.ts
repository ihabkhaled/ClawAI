import type { AudioSettingKey } from '../../audio-generation/constants/audio-setting-keys.constants';
import type { MEDIA_SETTING_KEYS } from '../constants/media-setting-keys.constants';

export type MediaSettingKey =
  (typeof MEDIA_SETTING_KEYS)[keyof typeof MEDIA_SETTING_KEYS] | AudioSettingKey;
