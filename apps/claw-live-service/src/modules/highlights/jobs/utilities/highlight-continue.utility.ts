import { HighlightStageStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_OPTIONAL_STAGES,
  HIGHLIGHT_STAGE_ORDER,
} from '../../contracts/constants/highlight-stage.constants';
import { HIGHLIGHT_PASSED_STAGE_STATUSES } from '../constants/highlight-continue.constants';
import type { HighlightContinueStageRun } from '../types/highlight-continue.types';

function isOptional(stage: string): boolean {
  return HIGHLIGHT_OPTIONAL_STAGES.some((optional) => String(optional) === stage);
}

/**
 * An optional stage that failed and let the job go on has an end time; one that was closed while it
 * was running (the job failed under it) has none and is still owed its work.
 */
function isSettledOptionalFailure(run: HighlightContinueStageRun): boolean {
  return (
    run.status === HighlightStageStatus.FAILED &&
    isOptional(String(run.stage)) &&
    run.finishedAt !== null
  );
}

/** The stage runs a continued job puts back to PENDING: every failed one the engine would stop on. */
export function highlightStageRunsToReopen(
  runs: readonly HighlightContinueStageRun[],
): HighlightContinueStageRun[] {
  return runs.filter(
    (run) => run.status === HighlightStageStatus.FAILED && !isSettledOptionalFailure(run),
  );
}

/**
 * True when the engine still has a stage to run for this job. A job whose every stage passed
 * (FINALIZE found no clip) has nothing to continue: running it again would only fail the same way.
 */
export function highlightHasOpenStage(runs: readonly HighlightContinueStageRun[]): boolean {
  const byStage = new Map(runs.map((run) => [String(run.stage), run]));
  return HIGHLIGHT_STAGE_ORDER.some((stage) => {
    const run = byStage.get(String(stage));
    return (
      run === undefined ||
      (!HIGHLIGHT_PASSED_STAGE_STATUSES.includes(run.status) && !isSettledOptionalFailure(run))
    );
  });
}
