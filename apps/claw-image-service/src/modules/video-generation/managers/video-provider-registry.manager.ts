import { HttpStatus, Injectable } from '@nestjs/common';

import {
  VIDEO_PROVIDER_CONNECTORS,
  VIDEO_PROVIDER_GEMINI,
  VIDEO_PROVIDER_GROK,
  VIDEO_PROVIDER_OPENROUTER,
} from '../../../common/constants';
import { BusinessException } from '../../../common/errors';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import type { MediaSettingKey } from '../../tunable-settings/types/media-settings.types';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import { createOpenrouterVideoClient } from '../adapters/openrouter-video.adapter';
import {
  MS_PER_SECOND,
  VIDEO_PROVIDER_DISABLED_CODE,
} from '../constants/video-generation.constants';
import { geminiVeoClient, xaiVideoClient } from '../constants/video-provider-clients.constants';
import type { VideoProviderClient } from '../types/video-generation.types';

/**
 * Which providers can film right now, and the client of each. Gemini and Grok are always on;
 * OpenRouter video answers only while `media.openrouterVideo.enabled` is on (seeded off: OpenRouter
 * has no fallback to another vendor and no zero data retention for video).
 */
@Injectable()
export class VideoProviderRegistryManager {
  constructor(private readonly settings: MediaSettingsService) {}

  /** True when the provider is known and, for OpenRouter, switched on. */
  isEnabled(provider: string): boolean {
    return (
      VIDEO_PROVIDER_CONNECTORS.has(provider) &&
      (provider !== VIDEO_PROVIDER_OPENROUTER ||
        this.settings.readMediaFlag(MEDIA_SETTING_KEYS.openrouterVideoEnabled))
    );
  }

  /** The connector and the client of an enabled provider, or a typed refusal. */
  resolve(provider: string): { connector: string; client: VideoProviderClient } {
    const connector = VIDEO_PROVIDER_CONNECTORS.get(provider);
    if (connector === undefined) {
      throw new BusinessException(
        `Unsupported video provider: ${provider}`,
        'UNSUPPORTED_VIDEO_PROVIDER',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!this.isEnabled(provider)) {
      throw new BusinessException(
        'This video provider is switched off',
        VIDEO_PROVIDER_DISABLED_CODE,
        HttpStatus.BAD_REQUEST,
      );
    }
    return { connector, client: this.clientOf(provider) };
  }

  private clientOf(provider: string): VideoProviderClient {
    if (provider === VIDEO_PROVIDER_GEMINI) {
      return geminiVeoClient;
    }
    return provider === VIDEO_PROVIDER_GROK ? xaiVideoClient : this.openrouterClient();
  }

  /** Bound to the admin's limits as they are now, so a change applies to the next job. */
  private openrouterClient(): VideoProviderClient {
    const seconds = (key: MediaSettingKey): number =>
      this.settings.readMediaNumber(key) * MS_PER_SECOND;
    return createOpenrouterVideoClient({
      startTimeoutMs: seconds(MEDIA_SETTING_KEYS.openrouterVideoStartSeconds),
      pollTimeoutMs: seconds(MEDIA_SETTING_KEYS.openrouterVideoPollSeconds),
      downloadTimeoutMs: seconds(MEDIA_SETTING_KEYS.openrouterVideoDownloadSeconds),
      maxBytes: this.settings.readMediaNumber(MEDIA_SETTING_KEYS.openrouterVideoMaxBytes),
    });
  }
}
