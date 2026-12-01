import { EVIDENCE_FETCH_PHASE_DEADLINE_MS } from '../../../common/constants/evidence.constants';
import { FRONTIER_RESERVED_MS } from '../../../common/constants/media-research.constants';
import { RESEARCH_EXTRACTION_BUDGET_MS } from '../../../common/constants/research-run-budget.constants';

/**
 * The page phase of a run: its usual 30 s, shorter only when admission and search left less before
 * the work deadline. A run that will extract keeps extraction's time free after it.
 */
export function pagePhaseBudgetMs(workDeadlineAt: number, extracts: boolean, now: number): number {
  const reserved = extracts ? RESEARCH_EXTRACTION_BUDGET_MS : 0;
  return Math.max(0, Math.min(EVIDENCE_FETCH_PHASE_DEADLINE_MS, workDeadlineAt - now - reserved));
}

/** The first page wave of the phase; the frontier keeps the same share of a shortened phase. */
export function firstWaveBudgetMs(pageBudgetMs: number, hasFrontier: boolean): number {
  const share = hasFrontier ? FRONTIER_RESERVED_MS / EVIDENCE_FETCH_PHASE_DEADLINE_MS : 0;
  return pageBudgetMs - Math.round(pageBudgetMs * share);
}

/** When extraction stops: its own budget from now, never past the run's work deadline. */
export function extractionDeadlineAt(workDeadlineAt: number, now: number): number {
  return Math.min(now + RESEARCH_EXTRACTION_BUDGET_MS, workDeadlineAt);
}
