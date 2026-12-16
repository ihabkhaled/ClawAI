import { FRONTIER_RESERVED_MS } from '../../../common/constants/media-research.constants';
import { RESEARCH_EXTRACTION_BUDGET_MS } from '../../../common/constants/research-run-budget.constants';
import { DEFAULT_RESEARCH_TUNABLES } from '../../tunable-settings/utilities/research-tunables.utility';

/**
 * The page phase of a run: its usual cap (`research.pages.phaseDeadlineMs`, 30 s by default), shorter only when
 * admission and search left less before the work deadline. A run that will extract keeps extraction's time free after it.
 */
export function pagePhaseBudgetMs(
  workDeadlineAt: number,
  extracts: boolean,
  now: number,
  phaseDeadlineMs: number = DEFAULT_RESEARCH_TUNABLES.fetchPhaseDeadlineMs,
): number {
  const reserved = extracts ? RESEARCH_EXTRACTION_BUDGET_MS : 0;
  return Math.max(0, Math.min(phaseDeadlineMs, workDeadlineAt - now - reserved));
}

/** The first page wave of the phase; the frontier keeps the same share of a shortened phase. */
export function firstWaveBudgetMs(
  pageBudgetMs: number,
  hasFrontier: boolean,
  phaseDeadlineMs: number = DEFAULT_RESEARCH_TUNABLES.fetchPhaseDeadlineMs,
): number {
  const share = hasFrontier ? FRONTIER_RESERVED_MS / phaseDeadlineMs : 0;
  return pageBudgetMs - Math.round(pageBudgetMs * share);
}

/** When extraction stops: its own budget from now, never past the run's work deadline. */
export function extractionDeadlineAt(workDeadlineAt: number, now: number): number {
  return Math.min(now + RESEARCH_EXTRACTION_BUDGET_MS, workDeadlineAt);
}
