import { Injectable } from '@nestjs/common';

import { MEDIA_SETTING_KEYS as KEY } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import type {
  VideoProjectLimits,
  VideoProjectSettings,
  VideoProjectSwitches,
  VideoSettingsReader,
} from '../types/video-project-settings.types';

/** The one door the video project reads the `media` registry through. */
@Injectable()
export class VideoProjectSettingsService implements VideoSettingsReader {
  constructor(private readonly media: MediaSettingsService) {}

  read(): VideoProjectSettings {
    return {
      ...this.readLimits(),
      ...this.readSwitches(),
      shapes: this.readShapes(),
      director: this.readDirector(),
    };
  }

  private flag(key: Parameters<MediaSettingsService['readMediaFlag']>[0]): boolean {
    return this.media.readMediaFlag(key);
  }

  private readSwitches(): VideoProjectSwitches {
    return {
      projectsEnabled: this.flag(KEY.videoProjectsEnabled),
      filmedEnabled: this.flag(KEY.videoFilmedEnabled),
      drawnEnabled: this.flag(KEY.videoMotionEnabled),
      captionsDefault: this.flag(KEY.videoCaptionsDefault),
      musicDefault: this.flag(KEY.videoMusicDefault),
      voiceDefault: this.flag(KEY.videoVoiceDefault),
      checkEnabled: this.flag(KEY.checkEnabled),
      picturesEnabled: this.flag(KEY.enabled) && this.flag(KEY.imageEnabled),
    };
  }

  private readShapes(): VideoProjectSettings['shapes'] {
    return {
      landscape: this.flag(KEY.videoShapeLandscape),
      portrait: this.flag(KEY.videoShapePortrait),
      square: this.flag(KEY.videoShapeSquare),
    };
  }

  private readLimits(): VideoProjectLimits {
    const number = (key: Parameters<MediaSettingsService['readMediaNumber']>[0]): number =>
      this.media.readMediaNumber(key);
    return {
      maxSeconds: number(KEY.videoMaxSeconds),
      defaultSeconds: number(KEY.videoDefaultSeconds),
      maxShots: number(KEY.videoMaxShots),
      maxPicturesPerVideo: number(KEY.videoMaxPicturesPerVideo),
      parallelShots: number(KEY.videoParallelShots),
      remakesPerShot: number(KEY.videoRemakesPerShot),
      confirmAboveCents: number(KEY.videoConfirmAboveCents),
      maxCostCents: number(KEY.videoMaxCostCents),
      platformDailyCents: number(KEY.videoPlatformDailyCents),
      vendorClipsPerDay: number(KEY.videoVendorClipsPerDay),
      jobTimeoutMinutes: number(KEY.videoJobTimeoutMinutes),
      shotTimeoutMinutes: number(KEY.videoShotTimeoutMinutes),
      pollSeconds: number(KEY.videoPollSeconds),
      queueLimit: number(KEY.videoQueueLimit),
      shotKeepDays: number(KEY.videoShotKeepDays),
      perUserAtOnce: number(KEY.perUserAtOnce),
      leaseSeconds: number(KEY.videoLeaseSeconds),
      workerTickSeconds: number(KEY.videoWorkerTickSeconds),
      workerConcurrency: number(KEY.videoWorkerConcurrency),
      maxResumes: number(KEY.videoMaxResumes),
      assembleAttempts: number(KEY.videoAssembleAttempts),
      quoteValidMinutes: number(KEY.videoQuoteValidMinutes),
      freePerMonth: number(KEY.videoFreePerMonth),
      freeMaxSeconds: number(KEY.videoFreeMaxSeconds),
      freeMaxCostCents: number(KEY.videoFreeMaxCostCents),
      draftReleaseMinutes: number(KEY.videoDraftReleaseMinutes),
      listPageSize: number(KEY.videoListPageSize),
      captionChars: number(KEY.videoCaptionChars),
      musicMaxSeconds: number(KEY.musicMaxSeconds),
      checkPassScore: number(KEY.checkPassScore),
      endCardSeconds: number(KEY.videoEndCardSeconds),
      fadeMs: number(KEY.videoFadeMs),
      defaultHeight: Number(this.media.readMediaText(KEY.videoDefaultHeight)),
      maxHeight: Number(this.media.readMediaText(KEY.videoMaxHeight)),
    };
  }

  private readDirector(): VideoProjectSettings['director'] {
    const number = (key: Parameters<MediaSettingsService['readMediaNumber']>[0]): number =>
      this.media.readMediaNumber(key);
    return {
      maxScenes: number(KEY.directorMaxScenes),
      maxCharacters: number(KEY.directorMaxCharacters),
      maxPlaces: number(KEY.directorMaxPlaces),
      maxReferencesPerShot: number(KEY.directorMaxReferencesPerShot),
      maxShotPromptChars: number(KEY.directorMaxShotPromptChars),
      maxTextChars: number(KEY.directorMaxTextChars),
      maxItems: number(KEY.directorMaxItems),
      maxSayCharsPerSecond: number(KEY.directorMaxSayCharsPerSecond),
      maxMaterialChars: number(KEY.directorMaxMaterialChars),
      maxReplyChars: number(KEY.directorMaxReplyChars),
      maxOutputTokens: number(KEY.directorMaxOutputTokens),
    };
  }
}
