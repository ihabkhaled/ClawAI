import { HighlightJobStatus, HighlightUploadStatus } from '../../../../generated/prisma';

/** Statuses that hold a file on the volume. */
export const HIGHLIGHT_UPLOAD_OPEN_STATUSES: readonly HighlightUploadStatus[] = [
  HighlightUploadStatus.UPLOADING,
  HighlightUploadStatus.VALIDATING,
  HighlightUploadStatus.READY,
];

/** Statuses with no file: nothing more can happen to the upload. */
export const HIGHLIGHT_UPLOAD_ENDED_STATUSES: readonly HighlightUploadStatus[] = [
  HighlightUploadStatus.REJECTED,
  HighlightUploadStatus.CANCELLED,
  HighlightUploadStatus.EXPIRED,
  HighlightUploadStatus.CONSUMED,
];

/** A job in one of these never reads its upload again. */
export const HIGHLIGHT_UPLOAD_ENDED_JOB_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
  HighlightJobStatus.FAILED,
  HighlightJobStatus.CANCELLED,
];
