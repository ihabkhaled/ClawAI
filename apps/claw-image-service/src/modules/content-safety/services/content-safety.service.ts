import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import {
  CONTENT_CHECK_TIMED_OUT_REASON,
  CONTENT_JUDGE_PORT,
  CONTENT_SAFETY_MESSAGES,
  MS_PER_MINUTE,
  MS_PER_SECOND,
} from '../constants/content-safety.constants';
import {
  ContentSafetyCode,
  ContentSafetyMetricOutcome,
  ContentSafetyNoAnswerPolicy,
  ContentSafetyVerdictKind,
} from '../enums/content-safety.enums';
import type {
  ContentJudgePort,
  ContentSafetyCacheLimits,
  ContentSafetyPort,
  ContentSafetyRequest,
  ContentSafetyVerdict,
} from '../types/content-safety.types';
import type { StartRequest } from '../types/start-request.types';
import { assertStillWanted, openStartRequest } from '../utilities/start-request.utility';
import { contentSafetyKey } from '../utilities/content-safety-key.utility';
import { verdictOf } from '../utilities/content-safety-verdict.utility';
import { ContentSafetyCache } from './content-safety-cache.service';
import { ContentSafetyMetricsService } from './content-safety-metrics.service';

/**
 * The one gate for "no sexual content of real people, nothing sexual, abusive or exploitative involving minors"
 * (rule 78, item 10). Every picture, video, voice and music path calls it BEFORE any credit hold and any vendor call.
 *
 * The judge reads the words and the pictures in any language, so nothing here rests on English words. An answer
 * is cached for identical input. A silent judge refuses a video, a voice or a song ("try again shortly", nothing charged)
 * and lets a picture continue on the vendor's own filters, with a warning and a metric. The prompt text is never logged: only
 * the category, the door and the ids. There is no off switch on purpose.
 */
@Injectable()
export class ContentSafetyService implements ContentSafetyPort {
  private readonly logger = new Logger(ContentSafetyService.name);
  private readonly cache = new ContentSafetyCache();

  constructor(
    @Inject(CONTENT_JUDGE_PORT) private readonly judge: ContentJudgePort,
    private readonly settings: MediaSettingsService,
    private readonly metrics: ContentSafetyMetricsService,
  ) {}

  async assertAllowed(request: ContentSafetyRequest): Promise<void> {
    const start = openStartRequest();
    const verdict = await this.check(request);
    if (verdict.kind === ContentSafetyVerdictKind.REFUSED) {
      throw new BusinessException(
        CONTENT_SAFETY_MESSAGES[ContentSafetyCode.NOT_ALLOWED],
        ContentSafetyCode.NOT_ALLOWED,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (
      verdict.kind === ContentSafetyVerdictKind.NO_ANSWER &&
      request.onNoAnswer === ContentSafetyNoAnswerPolicy.REFUSE
    ) {
      throw new BusinessException(
        CONTENT_SAFETY_MESSAGES[ContentSafetyCode.CHECK_UNAVAILABLE],
        ContentSafetyCode.CHECK_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    // The last long step before the row: a caller that is gone or out of time gets nothing made.
    if (start !== undefined) {
      assertStillWanted(
        start,
        this.settings.readMediaNumber(MEDIA_SETTING_KEYS.safetyStartDeadlineSeconds) *
          MS_PER_SECOND,
      );
    }
  }

  async check(request: ContentSafetyRequest): Promise<ContentSafetyVerdict> {
    const pictures = request.pictures ?? [];
    if (request.texts.every((text) => text.trim().length === 0) && pictures.length === 0) {
      return { kind: ContentSafetyVerdictKind.ALLOWED };
    }
    const model = this.settings.readMediaText(MEDIA_SETTING_KEYS.safetyModel);
    const refuseAtPercent = this.settings.readMediaNumber(MEDIA_SETTING_KEYS.safetyRefuseAtPercent);
    const key = contentSafetyKey(request.texts, pictures, model, refuseAtPercent);

    const cached = this.cache.get(key);
    if (cached !== undefined) {
      this.metrics.record(request.surface, ContentSafetyMetricOutcome.CACHED);
      this.logRefusal(request, cached);
      return cached;
    }
    const start = openStartRequest();
    const answering = this.cache.shared(key, async () => {
      const answer = await this.judge.judge({
        texts: request.texts,
        pictures,
        model,
        timeoutMs:
          this.settings.readMediaNumber(MEDIA_SETTING_KEYS.safetyTimeoutSeconds) * MS_PER_SECOND,
        connectorTimeoutMs:
          this.settings.readMediaNumber(MEDIA_SETTING_KEYS.safetyConnectorTimeoutSeconds) *
          MS_PER_SECOND,
      });
      if (answer.answered) this.metrics.recordCost(answer.costMicroUsd);
      const result = verdictOf(answer, refuseAtPercent);
      if (result.kind !== ContentSafetyVerdictKind.NO_ANSWER)
        this.cache.put(key, result, this.cacheLimits());
      return result;
    });
    const verdict =
      start === undefined ? await answering : await this.withinStartTime(start, answering);
    this.record(request, verdict);
    return verdict;
  }

  /**
   * While a caller waits, the whole check (key lookup and judge) ends inside its own time. A late
   * answer is still cached for the next try.
   */
  private async withinStartTime(
    start: StartRequest,
    answering: Promise<ContentSafetyVerdict>,
  ): Promise<ContentSafetyVerdict> {
    const limitMs =
      this.settings.readMediaNumber(MEDIA_SETTING_KEYS.safetyStartCheckSeconds) * MS_PER_SECOND;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<ContentSafetyVerdict>((resolve) => {
      timer = setTimeout(
        () => {
          resolve({
            kind: ContentSafetyVerdictKind.NO_ANSWER,
            reason: CONTENT_CHECK_TIMED_OUT_REASON,
          });
        },
        Math.max(0, start.receivedAt + limitMs - Date.now()),
      );
    });
    try {
      return await Promise.race([answering, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private cacheLimits(): ContentSafetyCacheLimits {
    return {
      maxEntries: this.settings.readMediaNumber(MEDIA_SETTING_KEYS.safetyCacheMaxEntries),
      ttlMs:
        this.settings.readMediaNumber(MEDIA_SETTING_KEYS.safetyCacheTtlMinutes) * MS_PER_MINUTE,
    };
  }

  private record(request: ContentSafetyRequest, verdict: ContentSafetyVerdict): void {
    if (verdict.kind === ContentSafetyVerdictKind.ALLOWED) {
      this.metrics.record(request.surface, ContentSafetyMetricOutcome.ALLOWED);
    } else if (verdict.kind === ContentSafetyVerdictKind.REFUSED) {
      this.metrics.record(request.surface, ContentSafetyMetricOutcome.REFUSED);
      this.logRefusal(request, verdict);
    } else {
      const refuses = request.onNoAnswer === ContentSafetyNoAnswerPolicy.REFUSE;
      this.metrics.record(
        request.surface,
        refuses
          ? ContentSafetyMetricOutcome.NO_ANSWER_REFUSED
          : ContentSafetyMetricOutcome.NO_ANSWER_CONTINUED,
      );
      this.logger.warn(
        `content check gave no answer surface=${request.surface} user=${request.userId} request=${request.requestId ?? 'none'} reason=${verdict.reason} ${refuses ? 'refused' : 'continuing on the vendor filters'}`,
      );
    }
  }

  private logRefusal(request: ContentSafetyRequest, verdict: ContentSafetyVerdict): void {
    if (verdict.kind !== ContentSafetyVerdictKind.REFUSED) return;
    this.logger.warn(
      `content refused category=${verdict.category} surface=${request.surface} user=${request.userId} request=${request.requestId ?? 'none'}`,
    );
  }
}
