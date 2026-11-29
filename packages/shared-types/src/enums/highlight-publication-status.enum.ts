/** State of one YouTube upload. Separate from the job: quota waits can last days. */
export enum HighlightPublicationStatus {
  QUEUED = 'QUEUED',
  WAITING_QUOTA = 'WAITING_QUOTA',
  UPLOADING = 'UPLOADING',
  PROCESSING = 'PROCESSING',
  PUBLISHED = 'PUBLISHED',
  FAILED = 'FAILED',
  /** YouTube may have the video. Never retried automatically. */
  OUTCOME_UNKNOWN = 'OUTCOME_UNKNOWN',
  CANCELLED = 'CANCELLED',
}
