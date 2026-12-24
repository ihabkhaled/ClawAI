import { HttpStatus, Injectable } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { MEDIA_SETTING_KEYS as KEY } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import { VideoProviderRegistryManager } from '../managers/video-provider-registry.manager';
import type { VideoAdminCaps, VideoShotLimits, VideoShotRefusal } from '../types/video-shot.types';
import { currentVideoModelId } from '../utilities/video-model-rename.utility';
import { meteredVideoModelKey } from '../utilities/video-price-key.utility';
import {
  defaultVideoHeight,
  offeredVideoLimits,
  videoModelRule,
  videoShotRefusal,
} from '../utilities/video-model-limits.utility';

/**
 * What a clip may be: the vendor's own limits for the model, narrowed by the admin's `media.video.*`
 * settings (longest, largest size, shapes offered). Every number is read at the call, so an admin
 * change applies to the next request. A request outside the limits is refused in words with the
 * nearest allowed value; it is never cut to fit.
 */
@Injectable()
export class VideoLimitsService {
  constructor(
    private readonly settings: MediaSettingsService,
    private readonly registry: VideoProviderRegistryManager,
  ) {}

  /** The admin side of the limits, read now. */
  caps(): VideoAdminCaps {
    const shapes = [
      this.settings.readMediaFlag(KEY.videoShapeLandscape) ? '16:9' : undefined,
      this.settings.readMediaFlag(KEY.videoShapePortrait) ? '9:16' : undefined,
      this.settings.readMediaFlag(KEY.videoShapeSquare) ? '1:1' : undefined,
    ].filter((shape): shape is string => shape !== undefined);
    return {
      maxSeconds: this.settings.readMediaNumber(KEY.videoMaxSeconds),
      maxHeight: Number(this.settings.readMediaText(KEY.videoMaxHeight)),
      shapes,
    };
  }

  /** What one model can do, for the size asked. Throws for an unknown or switched-off provider. */
  describe(provider: string, model: string, heightPixels?: number): VideoShotLimits {
    this.registry.resolve(provider);
    const rule = videoModelRule(provider, model);
    if (rule === undefined) {
      throw new BusinessException(
        `No video limits are known for ${model}`,
        'UNSUPPORTED_VIDEO_MODEL',
        HttpStatus.BAD_REQUEST,
      );
    }
    const offered = offeredVideoLimits(rule, this.caps());
    return {
      provider,
      model,
      ...offered,
      priceKey: meteredVideoModelKey(
        currentVideoModelId(model),
        heightPixels ?? this.defaultHeight(provider, model),
      ),
    };
  }

  /** The refusal in words, or null. A model with no known rule (a retired Veo id) is not judged here. */
  check(input: {
    provider: string;
    model: string;
    durationSeconds: number;
    aspectRatio: string;
    heightPixels: number;
  }): VideoShotRefusal | null {
    const rule = videoModelRule(input.provider, input.model);
    return rule === undefined
      ? null
      : videoShotRefusal(offeredVideoLimits(rule, this.caps()), input);
  }

  /** The admin's default length, never above what the model makes in one clip. */
  defaultSeconds(provider: string, model: string): number {
    const wanted = this.settings.readMediaNumber(KEY.videoDefaultSeconds);
    const rule = videoModelRule(provider, model);
    return rule === undefined
      ? wanted
      : Math.min(wanted, offeredVideoLimits(rule, this.caps()).maxSeconds);
  }

  /** The size filmed when nobody named one: the admin default, fitted to what the model offers. */
  defaultHeight(provider: string, model: string): number {
    const wanted = Number(this.settings.readMediaText(KEY.videoDefaultHeight));
    const rule = videoModelRule(provider, model);
    return rule === undefined
      ? wanted
      : defaultVideoHeight(offeredVideoLimits(rule, this.caps()).heights, wanted);
  }
}
