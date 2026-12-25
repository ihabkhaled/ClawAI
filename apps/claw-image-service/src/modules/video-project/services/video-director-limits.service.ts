import { Inject, Injectable } from '@nestjs/common';

import { VIDEO_MONEY_PORT, VIDEO_SETTINGS } from '../constants/video-project-runtime.constants';
import type { DirectorLimitsAnswer } from '../types/video-director-limits.types';
import type { VideoSettingsReader } from '../types/video-project-settings.types';
import type { VideoMoneyPort } from '../types/video-ports.types';

@Injectable()
export class VideoDirectorLimitsService {
  constructor(
    @Inject(VIDEO_SETTINGS) private readonly settings: VideoSettingsReader,
    @Inject(VIDEO_MONEY_PORT) private readonly money: VideoMoneyPort,
  ) {}

  async read(userId?: string): Promise<DirectorLimitsAnswer> {
    const s = this.settings.read();
    return {
      enabled: s.projectsEnabled,
      limits: {
        maxShots: s.maxShots,
        maxScenes: s.director.maxScenes,
        maxTotalSeconds: s.maxSeconds,
        maxCharacters: s.director.maxCharacters,
        maxPlaces: s.director.maxPlaces,
        maxReferencesPerShot: s.director.maxReferencesPerShot,
        maxShotPromptChars: s.director.maxShotPromptChars,
        maxTextChars: s.director.maxTextChars,
        maxItems: s.director.maxItems,
        maxSayCharsPerSecond: s.director.maxSayCharsPerSecond,
        maxMaterialChars: s.director.maxMaterialChars,
        maxReplyChars: s.director.maxReplyChars,
        maxOutputTokens: s.director.maxOutputTokens,
      },
      defaults: { seconds: s.defaultSeconds, maxSeconds: s.maxSeconds, height: s.defaultHeight },
      look: { filmedEnabled: s.filmedEnabled, drawnEnabled: s.drawnEnabled },
      voiceIncluded: await this.voiceIncluded(userId),
    };
  }

  /** The same rule the create route applies; unknown reads as included, and create still has the last word. */
  private async voiceIncluded(userId: string | undefined): Promise<boolean> {
    if (userId === undefined) return true;
    try {
      return !(await this.money.account(userId)).isFreePlan;
    } catch {
      return true;
    }
  }
}
