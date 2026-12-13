import { HighlightStageStatus } from '../../../../generated/prisma';

/** The stage states the engine does not run again (the same list as the runner's). */
export const HIGHLIGHT_PASSED_STAGE_STATUSES: readonly HighlightStageStatus[] = [
  HighlightStageStatus.SUCCEEDED,
  HighlightStageStatus.DEGRADED,
  HighlightStageStatus.SKIPPED,
];
