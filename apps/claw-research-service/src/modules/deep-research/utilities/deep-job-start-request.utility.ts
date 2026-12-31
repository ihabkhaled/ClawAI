import { randomUUID } from 'node:crypto';

import { DeepResearchJobOrigin } from '@claw/shared-types';

import {
  DEEP_CHAT_REQUEST_KEY_PREFIX,
  DEEP_PAGE_REQUEST_KEY_PREFIX,
} from '../constants/deep-admission.constants';
import { scopeOf } from './deep-research-scope.utility';
import type { InternalStartDeepJobDto, StartDeepJobDto } from '../dto/deep-job.dto';
import type { DeepJobStartRequest } from '../types/deep-admission.types';
import type { DeepResearchScope } from '../types/deep-research-scope.types';

/** The language and date choice of either start route. */
function requestScopeOf(
  dto: Pick<
    StartDeepJobDto,
    'languageScope' | 'researchLanguages' | 'dateScope' | 'dateFrom' | 'dateTo'
  >,
): DeepResearchScope | undefined {
  return scopeOf({
    ...(dto.languageScope === undefined ? {} : { languageScope: dto.languageScope }),
    ...(dto.researchLanguages === undefined ? {} : { languages: dto.researchLanguages }),
    ...(dto.dateScope === undefined ? {} : { dateScope: dto.dateScope }),
    ...(dto.dateFrom === undefined ? {} : { dateFrom: dto.dateFrom }),
    ...(dto.dateTo === undefined ? {} : { dateTo: dto.dateTo }),
  });
}

/**
 * A start from the Deep research page. The key is scoped to the user, so nobody can reach, or collide with,
 * another user's job by choosing the same text. Without a client key every call is a new start.
 */
export function pageStartRequestOf(userId: string, dto: StartDeepJobDto): DeepJobStartRequest {
  const scope = requestScopeOf(dto);
  return {
    ...(scope === undefined ? {} : { scope }),
    userId,
    origin: DeepResearchJobOrigin.PAGE,
    requestKey: `${DEEP_PAGE_REQUEST_KEY_PREFIX}${userId}:${dto.requestKey ?? randomUUID()}`,
    topic: dto.topic,
    questions: dto.questions ?? [],
    threadId: dto.threadId ?? null,
    focus: dto.focus ?? null,
    language: dto.language ?? null,
    model: dto.model ?? null,
    chatUserMessageId: null,
    chatAssistantMessageId: null,
    confirmedPaid: dto.confirmedPaid ?? false,
    confirmedPriceMicroUsd: dto.confirmedPriceMicroUsd ?? null,
    budgetMicroUsd: dto.budgetMicroUsd ?? null,
    ...(dto.options === undefined ? {} : { options: dto.options }),
    ...(dto.budgetChoice === undefined ? {} : { budgetChoice: dto.budgetChoice }),
    ...(dto.secondLimitMicroUsd === undefined
      ? {}
      : { secondLimitMicroUsd: dto.secondLimitMicroUsd }),
    ...(dto.disclosureConsent === undefined ? {} : { disclosureConsent: dto.disclosureConsent }),
    requested: {
      ...(dto.maxQueries === undefined ? {} : { maxQueries: dto.maxQueries }),
      ...(dto.maxPages === undefined ? {} : { maxPages: dto.maxPages }),
      ...(dto.maxMinutes === undefined ? {} : { maxMinutes: dto.maxMinutes }),
    },
  };
}

/** A start from chat-service: its key is the one it sends (else `chat:<userMessageId>`), so a retry is the same job. */
export function chatStartRequestOf(dto: InternalStartDeepJobDto): DeepJobStartRequest {
  const scope = requestScopeOf(dto);
  return {
    ...(scope === undefined ? {} : { scope }),
    userId: dto.userId,
    origin: DeepResearchJobOrigin.CHAT,
    requestKey: dto.idempotencyKey ?? `${DEEP_CHAT_REQUEST_KEY_PREFIX}${dto.userMessageId}`,
    topic: dto.topic,
    questions: [],
    threadId: dto.threadId,
    focus: dto.focus ?? null,
    language: dto.language ?? null,
    model: dto.model ?? null,
    chatUserMessageId: dto.userMessageId,
    chatAssistantMessageId: dto.assistantMessageId ?? null,
    confirmedPaid: dto.confirmedPaid,
    confirmedPriceMicroUsd: dto.confirmedPriceMicroUsd ?? null,
    budgetMicroUsd: dto.budgetMicroUsd ?? null,
    ...(dto.options === undefined ? {} : { options: dto.options }),
    ...(dto.disclosureConsent === undefined ? {} : { disclosureConsent: dto.disclosureConsent }),
    requested: {},
  };
}
