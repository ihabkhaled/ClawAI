import { HighlightJobStatus } from '../../../../generated/prisma';

/** The jobs that did not (fully) succeed: the user may start them again (ADR-270). */
export const HIGHLIGHT_RETRYABLE_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.FAILED,
  HighlightJobStatus.CANCELLED,
  HighlightJobStatus.COMPLETED_PARTIAL,
];

/** How long the uploaded file of such a job is kept when the policy names no number. */
export const HIGHLIGHT_DEFAULT_FAILED_UPLOAD_RETENTION_HOURS = 24;
