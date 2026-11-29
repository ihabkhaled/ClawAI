import type { HighlightJobDetail } from '@claw/shared-types';

/** Read model of a job for the stream route. Provided by jobs under HIGHLIGHT_JOB_VIEW_PORT. */
export type JobViewPort = {
  /** The owner's job as the first SSE frame shows it, or null: a foreign id is a 404. */
  snapshot(userId: string, jobId: string): Promise<HighlightJobDetail | null>;
};
