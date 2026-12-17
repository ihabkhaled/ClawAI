/** Mirrors research-service's `ResearchJobStatus` as the admin dashboard lists it. */
export enum DeepDashboardJobStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  WRITING = 'WRITING',
  COMPLETED = 'COMPLETED',
  COMPLETED_PARTIAL = 'COMPLETED_PARTIAL',
  CANCELLED = 'CANCELLED',
  FAILED = 'FAILED',
}
