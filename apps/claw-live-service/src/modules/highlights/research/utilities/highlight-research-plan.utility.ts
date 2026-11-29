import type { HighlightUnitTally, UnitSpec } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_RESEARCH_BRIEF_KEY,
  HIGHLIGHT_RESEARCH_IDENTIFY_KEY,
  HIGHLIGHT_RESEARCH_QUERY_KEY_PREFIX,
  HIGHLIGHT_RESEARCH_QUERY_PHASE,
} from '../constants/highlight-research.constants';
import {
  highlightIdentifyResultSchema,
  highlightQueryResultSchema,
} from '../schemas/highlight-research-reply.schema';
import type { HighlightIdentifyResult } from '../types/highlight-research-stage.types';

/** True when a search of this job failed or found nothing. */
function searchedPartly(finished: readonly HighlightUnitTally[]): boolean {
  return finished
    .filter((unit) => unit.unitKey.startsWith(HIGHLIGHT_RESEARCH_QUERY_KEY_PREFIX))
    .some((unit) => {
      const result = highlightQueryResultSchema.safeParse(unit.result);
      return !result.success || result.data.notes.length === 0;
    });
}

function querySpecs(identify: HighlightIdentifyResult, phase: number): UnitSpec[] {
  return identify.queries.map((planned, index) => ({
    unitKey: `${HIGHLIGHT_RESEARCH_QUERY_KEY_PREFIX}${String(index)}`,
    phase,
    input: { query: planned.query, language: planned.language },
  }));
}

/**
 * The later RESEARCH waves: the searches identify asked for (phase 1), then the brief. With no
 * search to run the brief is phase 1. A failed identify, or a planned brief, ends the asking.
 * Deterministic: it reads only the finished units.
 */
export function planHighlightResearchPhase(
  phase: number,
  finished: readonly HighlightUnitTally[],
): UnitSpec[] {
  if (finished.some((unit) => unit.unitKey === HIGHLIGHT_RESEARCH_BRIEF_KEY)) return [];
  const identified = highlightIdentifyResultSchema.safeParse(
    finished.find((unit) => unit.unitKey === HIGHLIGHT_RESEARCH_IDENTIFY_KEY)?.result,
  );
  if (!identified.success) return [];
  const identify = identified.data;
  if (phase === HIGHLIGHT_RESEARCH_QUERY_PHASE && identify.queries.length > 0) {
    return querySpecs(identify, phase);
  }
  return [
    {
      unitKey: HIGHLIGHT_RESEARCH_BRIEF_KEY,
      phase,
      input: { identify, partial: searchedPartly(finished) },
    },
  ];
}
