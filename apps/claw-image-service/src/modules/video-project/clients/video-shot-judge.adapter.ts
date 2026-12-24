import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpGet, httpPost } from '@common/utilities';
import {
  askDecision,
  type DecisionConnectorConfig,
  DecisionOutcomeStatus,
  DecisionQuestionKind,
} from '../../media-judge';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import {
  JUDGE_CONNECTOR,
  JUDGE_HTTP_TIMEOUT_MS,
  JUDGE_INSTRUCTIONS,
  JUDGE_MAX_QUESTIONS,
  JUDGE_POINTS_PER_UNIT,
  JUDGE_QUESTION_KEY,
} from '../constants/video-project-judge.constants';
import { JUDGE_FRAME_AT_HALF, MS_PER_SECOND } from '../constants/video-project-runtime.constants';
import type { FrameAnswer } from '../types/video-project-judge.types';
import type { JudgeOutcome, ShotJudgePort } from '../types/video-ports.types';

/**
 * The quality check of one first-try clip: one frame from the middle of the clip (file-service) and one yes or no
 * question to the Gemini judge (media-judge). It only ever says PASS or FAIL when the judge really answered; no key,
 * no frame, a timeout or a safety block is SKIPPED and the clip is delivered unchecked. The judge call is the
 * platform's cost, never the user's. Nothing about the brief or the frame is logged.
 */
@Injectable()
export class VideoShotJudgeAdapter implements ShotJudgePort {
  private readonly logger = new Logger(VideoShotJudgeAdapter.name);

  constructor(private readonly settings: MediaSettingsService) {}

  async judge(input: Parameters<ShotJudgePort['judge']>[0]): Promise<JudgeOutcome> {
    try {
      const frame = await this.frameOf(input);
      const config = await this.connector();
      if (frame === null || config === null) return { kind: 'SKIPPED' };
      const outcome = await askDecision(
        config,
        [
          {
            key: JUDGE_QUESTION_KEY,
            kind: DecisionQuestionKind.YES_NO,
            instructions: `${JUDGE_INSTRUCTIONS}${JSON.stringify(input.brief)}`,
          },
        ],
        [{ kind: 'image', bytes: Buffer.from(frame.base64, 'base64'), mimeType: frame.mimeType }],
        {
          timeoutMs:
            this.settings.readMediaNumber(MEDIA_SETTING_KEYS.checkTimeoutSeconds) * MS_PER_SECOND,
          maxInputBytes: this.settings.readMediaNumber(MEDIA_SETTING_KEYS.checkMaxInputBytes),
          maxQuestions: JUDGE_MAX_QUESTIONS,
          microUsdPerMillionInputTokens: null,
        },
      );
      if (outcome.status !== DecisionOutcomeStatus.ANSWERED) return { kind: 'SKIPPED' };
      const answer = outcome.answers.find((item) => item.key === JUDGE_QUESTION_KEY);
      if (answer?.kind !== DecisionQuestionKind.YES_NO) return { kind: 'SKIPPED' };
      const costMicroUsd = outcome.cost.costMicroUsd ?? 0;
      return answer.yes * JUDGE_POINTS_PER_UNIT >= input.passScore
        ? { kind: 'PASS', costMicroUsd }
        : { kind: 'FAIL', costMicroUsd };
    } catch {
      this.logger.warn('the judge could not look at a clip; it is delivered unchecked');
      return { kind: 'SKIPPED' };
    }
  }

  private async frameOf(input: Parameters<ShotJudgePort['judge']>[0]): Promise<FrameAnswer | null> {
    const frames = await httpPost<FrameAnswer[]>(
      `${AppConfig.get().FILE_SERVICE_URL}/api/v1/internal/files/${encodeURIComponent(input.fileId)}/video-frames`,
      {
        userId: input.userId,
        timestampsMs: [Math.floor(input.seconds * MS_PER_SECOND * JUDGE_FRAME_AT_HALF)],
      },
      { timeout: JUDGE_HTTP_TIMEOUT_MS, headers: { Authorization: buildInterServiceAuthHeader() } },
    );
    return frames.at(0) ?? null;
  }

  private async connector(): Promise<DecisionConnectorConfig | null> {
    const answer = await httpGet<{ apiKey?: string; baseUrl?: string | null }>(
      `${AppConfig.get().CONNECTOR_SERVICE_URL}/api/v1/internal/connectors/config?provider=${encodeURIComponent(JUDGE_CONNECTOR)}`,
      { timeout: JUDGE_HTTP_TIMEOUT_MS, headers: { Authorization: buildInterServiceAuthHeader() } },
    );
    return answer.apiKey === undefined || answer.baseUrl === undefined || answer.baseUrl === null
      ? null
      : { apiKey: answer.apiKey, baseUrl: answer.baseUrl };
  }
}
