import type { HighlightJobStatus } from '../../../../generated/prisma';

/** A job that ended and whose finished event and notification are still to be sent. */
export type HighlightPendingFinishedJob = {
  id: string;
  userId: string;
  status: HighlightJobStatus;
  clipCount: number;
  autoUpload: boolean;
  startedAt: Date | null;
  finishedAt: Date | null;
  finishedEventPendingAt: Date | null;
  clipsExpireAt: Date | null;
  resultsWipedAt: Date | null;
  clips: { status: string }[];
};
