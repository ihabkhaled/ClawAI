import type { HighlightStageRun } from '../../../../generated/prisma';

/** What continuing a failed job reads of a stage run. */
export type HighlightContinueStageRun = Pick<
  HighlightStageRun,
  'id' | 'stage' | 'status' | 'finishedAt'
>;

export type HighlightContinueRequest = {
  userId: string;
  jobId: string;
  /** The plan's running-jobs limit, checked under the user's admission lock. */
  concurrentJobs: number;
};
