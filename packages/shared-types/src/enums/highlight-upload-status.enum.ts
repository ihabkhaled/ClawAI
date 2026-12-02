/** The state of one video-file upload (`/highlights/uploads`, ADR-254). */
export enum HighlightUploadStatus {
  /** Chunks are being received. */
  UPLOADING = 'UPLOADING',
  /** Every chunk arrived; the file is being checked. Poll the status route. */
  VALIDATING = 'VALIDATING',
  /** Checked: the answer carries a source token for the estimate and the create call. */
  READY = 'READY',
  /** The check refused the file; `errorCode` says why. The file is already deleted. */
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
  /** Nobody used it in time. The file is deleted. */
  EXPIRED = 'EXPIRED',
  /** A job took the file; the upload's own copy is deleted. */
  CONSUMED = 'CONSUMED',
}
