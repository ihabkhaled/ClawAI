import { z } from 'zod';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { withLanguageTally } from './deep-language-outcomes.utility';
import type { DeepJobQueryAnswer } from '../types/deep-discovery.types';
import type { DeepJobPlanState, DeepJobSearchPhase } from '../types/deep-research.types';

const failedProvidersSchema = z.object({
  providers: z.array(z.object({ errorCode: z.string().nullable() })),
});

const sentRequestsSchema = z.object({ searchRequestCount: z.number().int().nonnegative() });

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
    queuedMs: 0,
    requestsSent: 0,
    requestsAnswered: 0,
    languages: {},
    units: { answered: 0, failed: 0 },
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
  language?: string | null,
): void {
  const found = new Set(
    answer.hits.map((hit) => hit.canonicalKey).filter((key) => !knownKeys.has(key)),
  ).size;
  phase.languages = withLanguageTally(phase.languages, language, {
    sent: answer.sent,
    answered: answer.answered,
    found,
  });
  phase.requestsSent += answer.sent;
  phase.requestsAnswered += answer.answered;
  if (answer.answered === 0) {
    phase.failed += 1;
    // A search the job's own limit stopped is not our failure.
    phase.units.failed += answer.moneyRefused ? 0 : 1;
    phase.consecutiveFailures += 1;
    phase.rateLimited = phase.rateLimited || answer.rateLimited;
    return;
  }
  phase.units.answered += 1;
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

/**
 * How many requests a failed search sent: 0 when it was refused before the wire (a spent daily cap, a row that
 * cannot be called). A failure that does not say is counted as one, so a billed call is never missed.
 */
export function requestsSentOf(error: unknown): number {
  if (!(error instanceof BusinessException)) {
    return 1;
  }
  const parsed = sentRequestsSchema.safeParse(error.details);
  return parsed.success ? parsed.data.searchRequestCount : 1;
}

const refusalReasonSchema = z.object({ reason: z.string() });

/** Why a job's ledger refused a call; empty when the error says nothing. */
export function moneyRefusalReasonOf(error: BusinessException): string {
  const parsed = refusalReasonSchema.safeParse(error.details);
  return parsed.success ? parsed.data.reason : '';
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
