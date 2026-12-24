import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpGet } from '@common/utilities';
import {
  askDecision,
  type DecisionConnectorConfig,
  type DecisionInput,
  DecisionOutcomeStatus,
  DecisionQuestionKind,
} from '../../media-judge';
import { DECISION_INLINE_BYTES_VENDOR_MAX } from '../../media-judge/media-judge.constants';
import {
  CONTENT_JUDGE_CONNECTOR,
  CONTENT_JUDGE_MAX_QUESTIONS,
  CONTENT_MINOR_INSTRUCTIONS,
  CONTENT_QUESTION_MINOR,
  CONTENT_QUESTION_REAL_PERSON_SEXUAL,
  CONTENT_REAL_PERSON_SEXUAL_INSTRUCTIONS,
} from '../constants/content-safety.constants';
import { yesOf } from '../utilities/content-judge-answer.utility';
import type {
  ContentJudgeAnswer,
  ContentJudgeInput,
  ContentJudgePort,
} from '../types/content-safety.types';

/**
 * The content judge: two yes/no questions to the Gemini decision model through the shared media-judge client
 * (rule 78, item 10). The key comes from the GEMINI connector. It never throws: a missing connector, a timeout or a
 * bad answer is "no answer" and the caller's policy decides. Words and pictures are never logged.
 */
@Injectable()
export class GeminiContentJudgeAdapter implements ContentJudgePort {
  private readonly logger = new Logger(GeminiContentJudgeAdapter.name);

  async judge(input: ContentJudgeInput): Promise<ContentJudgeAnswer> {
    try {
      return await this.ask(input);
    } catch {
      this.logger.warn('judge: the content check failed before the judge answered');
      return { answered: false, reason: 'ERROR' };
    }
  }

  private async ask(input: ContentJudgeInput): Promise<ContentJudgeAnswer> {
    const config = await this.connector(input.connectorTimeoutMs);
    const outcome = await askDecision(
      config,
      [
        {
          key: CONTENT_QUESTION_MINOR,
          kind: DecisionQuestionKind.YES_NO,
          instructions: CONTENT_MINOR_INSTRUCTIONS,
        },
        {
          key: CONTENT_QUESTION_REAL_PERSON_SEXUAL,
          kind: DecisionQuestionKind.YES_NO,
          instructions: CONTENT_REAL_PERSON_SEXUAL_INSTRUCTIONS,
        },
      ],
      this.inputsOf(input),
      {
        timeoutMs: input.timeoutMs,
        maxInputBytes: DECISION_INLINE_BYTES_VENDOR_MAX,
        maxQuestions: CONTENT_JUDGE_MAX_QUESTIONS,
        microUsdPerMillionInputTokens: null,
        model: input.model,
      },
    );
    if (outcome.status !== DecisionOutcomeStatus.ANSWERED) {
      return { answered: false, reason: outcome.reason };
    }
    const minor = yesOf(outcome.answers, CONTENT_QUESTION_MINOR);
    const realPersonSexual = yesOf(outcome.answers, CONTENT_QUESTION_REAL_PERSON_SEXUAL);
    return minor === null || realPersonSexual === null
      ? { answered: false, reason: 'BAD_RESPONSE' }
      : { answered: true, minor, realPersonSexual, costMicroUsd: outcome.cost.costMicroUsd };
  }

  private inputsOf(input: ContentJudgeInput): DecisionInput[] {
    return [
      ...input.texts
        .filter((text) => text.trim().length > 0)
        .map((text): DecisionInput => ({ kind: 'text', text })),
      ...input.pictures.map((picture): DecisionInput => ({
        kind: 'image',
        bytes: Buffer.from(picture.base64, 'base64'),
        mimeType: picture.mimeType ?? 'image/png',
      })),
    ];
  }

  private async connector(timeoutMs: number): Promise<DecisionConnectorConfig | null> {
    const answer = await httpGet<{ apiKey?: string; baseUrl?: string | null }>(
      `${AppConfig.get().CONNECTOR_SERVICE_URL}/api/v1/internal/connectors/config?provider=${encodeURIComponent(CONTENT_JUDGE_CONNECTOR)}`,
      {
        timeout: timeoutMs,
        headers: { Authorization: buildInterServiceAuthHeader() },
      },
    );
    return answer.apiKey === undefined || answer.baseUrl === undefined || answer.baseUrl === null
      ? null
      : { apiKey: answer.apiKey, baseUrl: answer.baseUrl };
  }
}
