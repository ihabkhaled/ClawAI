import { z } from 'zod';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import type { DeepJobQueryAnswer } from '../types/deep-discovery.types';
import type { DeepJobPlanState, DeepJobSearchPhase } from '../types/deep-research.types';

const failedProvidersSchema = z.object({
  providers: z.array(z.object({ errorCode: z.string().nullable() })),
});

export function emptySearchPhase(
  consecutiveFailures: number,
  state: DeepJobPlanState,
): DeepJobSearchPhase {
  return {
    attempted: [],
    untried: [],
    hits: [],
    dryQueries: state.dryQueries,
    foundSomething: false,
    failed: 0,
    consecutiveFailures,
    cachedSearches: 0,
    providersUsed: [],
    rateLimited: false,
    moneyCapped: false,
    requestsSent: 0,
    requestsAnswered: 0,
    lost: false,
    stop: null,
  };
}

/**
 * Records one query's answer from every engine: its hits, whether any is new, and who answered. A query where no
 * engine answered is one failed query; a rate limit only backs the job off when it is why nothing answered.
 */
export function noteQuery(
  phase: DeepJobSearchPhase,
  answer: DeepJobQueryAnswer,
  knownKeys: Set<string>,
): void {
  phase.requestsSent += answer.sent;
  phase.requestsAnswered += answer.answered;
  if (answer.answered === 0) {
    phase.failed += 1;
    phase.consecutiveFailures += 1;
    phase.rateLimited = phase.rateLimited || answer.rateLimited;
    return;
  }
  const fresh = answer.hits.filter((hit) => !knownKeys.has(hit.canonicalKey));
  for (const hit of fresh) {
    knownKeys.add(hit.canonicalKey);
  }
  phase.hits.push(...answer.hits);
  phase.dryQueries = fresh.length === 0 ? phase.dryQueries + 1 : 0;
  phase.foundSomething = phase.foundSomething || fresh.length > 0;
  phase.consecutiveFailures = 0;
  phase.cachedSearches += answer.cached;
  phase.providersUsed = [...new Set([...phase.providersUsed, ...answer.engines])];
}

/** True when a failed search failed because a provider said "too many requests". */
export function isRateLimitedFailure(error: unknown): boolean {
  if (!(error instanceof BusinessException)) {
    return false;
  }
  const parsed = failedProvidersSchema.safeParse(error.details);
  return (
    parsed.success &&
    parsed.data.providers.some(
      (provider) => provider.errorCode === ResearchErrorCode.PROVIDER_RATE_LIMITED,
    )
  );
}
