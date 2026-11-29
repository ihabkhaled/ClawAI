/** State of one stage of a job. */
export enum HighlightStageStatus {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  SUCCEEDED = 'SUCCEEDED',
  SKIPPED = 'SKIPPED',
  DEGRADED = 'DEGRADED',
  FAILED = 'FAILED',
}
