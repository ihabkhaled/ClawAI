import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { httpPost } from '@common/utilities';

import { trimTrailingSlashes } from '../../common/utilities/trailing-slash.utility';
import {
  DECISION_DEFAULT_MODEL,
  DECISION_PATH,
  DECISION_SAFETY_ERROR_CODES,
} from './media-judge.constants';
import { DecisionNoAnswerReason, DecisionOutcomeStatus } from './media-judge.enums';
import type {
  DecisionConnectorConfig,
  DecisionInput,
  DecisionLimits,
  DecisionOutcome,
  DecisionQuestion,
  DecisionWireResponse,
} from './media-judge.types';
import { requestIsValid, toWireRequest } from './utilities/decision-request.utility';
import { costOf, parseAnswers } from './utilities/decision-response.utility';

const logger = new Logger('GeminiDecisionClient');

const noAnswer = (reason: DecisionNoAnswerReason): DecisionOutcome => ({
  status: DecisionOutcomeStatus.NO_ANSWER,
  reason,
});

type ErrorShape = {
  code?: string;
  response?: { status?: number; data?: { error?: { code?: string } } };
};

function reasonFor(error: unknown): DecisionNoAnswerReason {
  const shape = (typeof error === 'object' && error !== null ? error : {}) as ErrorShape;
  if (shape.code === 'ECONNABORTED' || shape.code === 'ETIMEDOUT') {
    return DecisionNoAnswerReason.TIMEOUT;
  }
  const vendorCode = shape.response?.data?.error?.code;
  const isBlocked =
    shape.response?.status === 400 &&
    vendorCode !== undefined &&
    DECISION_SAFETY_ERROR_CODES.has(vendorCode);
  return isBlocked ? DecisionNoAnswerReason.SAFETY_BLOCKED : DecisionNoAnswerReason.PROVIDER_ERROR;
}

/**
 * Gemini Decision (POST {base}/decisions, key in `x-goog-api-key`). Never throws: a
 * missing connector, a bad request, a timeout or any provider failure is NO_ANSWER, so
 * the caller delivers without the check. Questions and inputs are never logged.
 */
export const askDecision = async (
  config: DecisionConnectorConfig | null,
  questions: readonly DecisionQuestion[],
  inputs: readonly DecisionInput[],
  limits: DecisionLimits,
): Promise<DecisionOutcome> => {
  if (config === null || config.apiKey.length === 0 || config.baseUrl.length === 0) {
    return noAnswer(DecisionNoAnswerReason.NOT_CONFIGURED);
  }
  if (!requestIsValid(questions, inputs, limits)) {
    return noAnswer(DecisionNoAnswerReason.INVALID_REQUEST);
  }
  const base = trimTrailingSlashes(config.baseUrl).replace(/\/openai$/u, '');
  const model = limits.model ?? DECISION_DEFAULT_MODEL;
  let response: DecisionWireResponse;
  try {
    response = await httpPost<DecisionWireResponse>(
      `${base}${DECISION_PATH}`,
      toWireRequest(model, questions, inputs),
      { headers: { 'x-goog-api-key': config.apiKey }, timeout: limits.timeoutMs },
      declaredHost(base),
    );
  } catch (error: unknown) {
    const reason = reasonFor(error);
    logger.warn(`decision: model=${model} questions=${String(questions.length)} reason=${reason}`);
    return noAnswer(reason);
  }
  const answers = parseAnswers(questions, response);
  if (answers === null) return noAnswer(DecisionNoAnswerReason.BAD_RESPONSE);
  return {
    status: DecisionOutcomeStatus.ANSWERED,
    answers,
    cost: costOf(response, limits.microUsdPerMillionInputTokens),
  };
};
