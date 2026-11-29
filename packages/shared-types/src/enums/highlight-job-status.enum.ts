/** Highlight Studio job state. QUEUED -> RUNNING -> COMPLETED, COMPLETED_PARTIAL or FAILED. */
export enum HighlightJobStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  /** No credit, or the approved cap is reached. */
  PAUSED_CREDITS = 'PAUSED_CREDITS',
  CANCELLING = 'CANCELLING',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
  /** At least one clip is ready, but fewer than asked. */
  COMPLETED_PARTIAL = 'COMPLETED_PARTIAL',
  FAILED = 'FAILED',
  /** Being removed; the row disappears when it is done. */
  DELETING = 'DELETING',
}
