import type { HighlightErrorCode } from '@claw/shared-types';

import type { HighlightStageRun } from '../../../../generated/prisma';
import type { HighlightPlanUsage, HighlightUsageWindow } from './highlight-job-records.types';

/** What continuing a failed job reads of a stage run. */
export type HighlightContinueStageRun = Pick<
  HighlightStageRun,
  'id' | 'stage' | 'status' | 'finishedAt'
>;

export type HighlightContinueRequest = {
  userId: string;
  jobId: string;
  /** The UTC day and month the plan limits count, as for a new job. */
  window: HighlightUsageWindow;
  /**
   * The plan's limits for one more run of this job, given the usage read under the user's
   * admission lock and whether this month already counts the job (or it belongs to an earlier month).
   */
  refuse: (usage: HighlightPlanUsage, alreadyCounted: boolean) => HighlightErrorCode | null;
};
