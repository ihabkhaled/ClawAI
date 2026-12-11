import { HighlightClipEditStatus, HighlightJobStatus } from '../../../../generated/prisma';

/** A re-cut in one of these is still going. */
export const HIGHLIGHT_ACTIVE_CLIP_EDIT_STATUSES = [
  HighlightClipEditStatus.QUEUED,
  HighlightClipEditStatus.RENDERING,
];

/** Only a job that finished with clips has clips to cut again. */
export const HIGHLIGHT_CLIP_EDIT_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
];

/** Re-cuts one user may have queued or rendering at once: the worker renders them one by one. */
export const HIGHLIGHT_ACTIVE_CLIP_EDITS_PER_USER = 3;
