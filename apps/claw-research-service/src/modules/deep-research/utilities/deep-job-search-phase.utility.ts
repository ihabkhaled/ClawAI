import { z } from 'zod';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import type { SearchExecutionResult } from '../../search/types/search-execution-result.types';
import type {
  DeepJobHit,
  DeepJobPlanState,
  DeepJobSearchPhase,
} from '../types/deep-research.types';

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
    lost: false,
    stop: null,
  };
}

/** Records one answered query: its hits, whether any is new, and who answered. */
export function noteAnswer(
  phase: DeepJobSearchPhase,
  result: SearchExecutionResult,
  hits: readonly DeepJobHit[],
  knownKeys: Set<string>,
): void {
  const fresh = hits.filter((hit) => !knownKeys.has(hit.canonicalKey));
  for (const hit of fresh) {
    knownKeys.add(hit.canonicalKey);
  }
  phase.hits.push(...hits);
  phase.dryQueries = fresh.length === 0 ? phase.dryQueries + 1 : 0;
  phase.foundSomething = phase.foundSomething || fresh.length > 0;
  phase.consecutiveFailures = 0;
  phase.cachedSearches += result.cached === true ? 1 : 0;
  const answered = result.providers.filter((provider) => provider.resultCount > 0);
  phase.providersUsed = [
    ...new Set([...phase.providersUsed, ...answered.map((provider) => provider.name)]),
  ];
  phase.rateLimited =
    phase.rateLimited ||
    result.providers.some(
      (provider) => provider.errorCode === ResearchErrorCode.PROVIDER_RATE_LIMITED,
    );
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
