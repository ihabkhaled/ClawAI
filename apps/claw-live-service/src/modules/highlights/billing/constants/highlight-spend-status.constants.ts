import { HighlightJobStatus } from '../../../../generated/prisma';

/** A job in one of these states accepts no new spend. */
export const HIGHLIGHT_STOPPED_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.CANCELLING,
  HighlightJobStatus.CANCELLED,
  HighlightJobStatus.DELETING,
];
