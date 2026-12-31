import { z } from 'zod';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { withLanguageTally } from './deep-language-outcomes.utility';
import { addedEngineStats } from './deep-routing.utility';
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
    drySiteQueries: state.drySiteQueries ?? 0,
    engines: {},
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
  knownHosts?: Set<string>,
): void {
  noteEngines(phase, answer, knownKeys);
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
  if (knownHosts !== undefined) {
    const sites = fresh.filter((hit) => !knownHosts.has(hit.host)).map((hit) => hit.host);
    for (const site of sites) {
      knownHosts.add(site);
    }
    phase.drySiteQueries = sites.length === 0 ? phase.drySiteQueries + 1 : 0;
  }
  phase.foundSomething = phase.foundSomething || fresh.length > 0;
  phase.consecutiveFailures = 0;
  phase.cachedSearches += answer.cached;
  phase.providersUsed = [...new Set([...phase.providersUsed, ...answer.engines])];
}

/** Two askings of one query (the routed rows, then the rest) as one answer. */
export function mergedAnswers(
  first: DeepJobQueryAnswer,
  next: DeepJobQueryAnswer,
): DeepJobQueryAnswer {
  return {
    hits: [...first.hits, ...next.hits],
    sent: first.sent + next.sent,
    answered: first.answered + next.answered,
    cached: first.cached + next.cached,
    engines: [...new Set([...first.engines, ...next.engines])],
    rateLimited: first.rateLimited || next.rateLimited,
    allowanceRefused: first.allowanceRefused || next.allowanceRefused,
    moneyRefused: first.moneyRefused || next.moneyRefused,
    byEngine: [...(first.byEngine ?? []), ...(next.byEngine ?? [])],
  };
}

/** Adds each row's work to the phase; a link counts for a row only when it alone found it and the job lacks it. */
function noteEngines(
  phase: DeepJobSearchPhase,
  answer: DeepJobQueryAnswer,
  knownKeys: ReadonlySet<string>,
): void {
  const rows = answer.byEngine ?? [];
  const finders = new Map<string, number>();
  for (const row of rows) {
    for (const key of new Set(row.keys)) {
      finders.set(key, (finders.get(key) ?? 0) + 1);
    }
  }
  phase.engines = addedEngineStats(
    phase.engines,
    Object.fromEntries(
      rows.map((row) => [
        row.rowId,
        {
          sent: row.sent,
          answered: row.answered,
          unique: [...new Set(row.keys)].filter(
            (key) => finders.get(key) === 1 && !knownKeys.has(key),
          ).length,
          ms: row.ms,
        },
      ]),
    ),
  );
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
