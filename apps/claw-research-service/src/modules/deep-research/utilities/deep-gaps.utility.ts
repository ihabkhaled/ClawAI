import {
  sharedTokenCount,
  significantTokens,
} from '../../research/utilities/thread-memory.utility';
import { queryKeyOf } from './deep-job-query-planner.utility';
import { agreementsOf, conflictCountOf } from './deep-source-agreement.utility';
import { unusedPlanQueries } from './deep-plan-schedule.utility';
import { vetQuery } from './deep-plan-vetting.utility';
import type { DeepJobPlanState } from '../types/deep-research.types';
import type {
  DeepPlannerLimits,
  DeepPlanQuery,
  DeepResearchPlanDocument,
  DeepRoundRecord,
} from '../types/deep-planner.types';

/**
 * The sub-questions with weak evidence: fewer than `minNotes` of the job's notes share a good part of the
 * question's words. Decided in code from the notes already written; no model reads a note to decide this.
 */
export function weakSubQuestions(
  subQuestions: readonly string[],
  notes: readonly string[],
  minNotes: number,
): number[] {
  const noteTokens = notes.map((note) => significantTokens(note));
  return subQuestions.flatMap((question, index) => {
    const wanted = significantTokens(question);
    const needed = Math.max(1, Math.ceil(wanted.size / 3));
    const covering = noteTokens.filter(
      (tokens) => sharedTokenCount(wanted, tokens) >= needed,
    ).length;
    return covering < minNotes ? [index] : [];
  });
}

/**
 * Queries a gap round can add without any model: the plan's held-back queries for the weak sub-questions first, then
 * the weak sub-question itself as a query. Each is vetted and none was asked before.
 */
export function codeGapQueries(
  plan: DeepResearchPlanDocument,
  state: DeepJobPlanState,
  weak: readonly number[],
  limits: Pick<DeepPlannerLimits, 'gapQueriesPerRound' | 'maxQueryChars'>,
): DeepPlanQuery[] {
  const reserved = unusedPlanQueries(state, plan.reserve).filter(
    (entry) => entry.subQuestion !== null && weak.includes(entry.subQuestion),
  );
  const asked = weak.flatMap((index) => {
    const question = plan.subQuestions.at(index);
    const query = question === undefined ? null : vetQuery(question, limits.maxQueryChars);
    return query === null
      ? []
      : [
          {
            query,
            language: plan.language,
            country: null,
            sourceType: null,
            subQuestion: index,
            origin: 'GAP' as const,
          },
        ];
  });
  return freshQueries([...reserved, ...asked], state, limits.gapQueriesPerRound);
}

/** Up to `limit` queries that are not already scheduled or asked, each once. */
export function freshQueries(
  queries: readonly DeepPlanQuery[],
  state: DeepJobPlanState,
  limit: number,
): DeepPlanQuery[] {
  const used = new Set(state.used);
  return queries
    .filter((entry) => {
      const key = queryKeyOf(entry.query);
      const fresh = !used.has(key);
      used.add(key);
      return fresh;
    })
    .slice(0, Math.max(0, limit));
}

/** What the job holds now: websites read, pairs of notes with different figures, weak sub-questions. */
export function roundRecordOf(
  pages: ReadonlyArray<{ host: string; text: string }>,
  weak: number,
): DeepRoundRecord {
  const sources = pages.map((page, id) => ({ id, host: page.host, text: page.text }));
  return {
    sites: new Set(pages.map((page) => page.host)).size,
    conflicts: conflictCountOf(agreementsOf(sources)),
    weak,
  };
}

/** True when the round before this one brought nothing meaningful, so another is not worth its money. */
export function isPlateau(
  before: DeepRoundRecord | undefined,
  now: DeepRoundRecord,
  minNewSites: number,
): boolean {
  return (
    before !== undefined &&
    minNewSites > 0 &&
    now.sites - before.sites < minNewSites &&
    now.conflicts <= before.conflicts &&
    now.weak >= before.weak
  );
}
