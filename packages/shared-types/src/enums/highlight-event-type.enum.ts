/** SSE frame types of `GET /highlights/jobs/:id/stream`. */
export enum HighlightEventType {
  JOB_SNAPSHOT = 'job.snapshot',
  JOB_STATUS = 'job.status',
  STAGE_PROGRESS = 'stage.progress',
  ACTIVITY = 'activity',
  CLIP_UPDATED = 'clip.updated',
  BILLING_UPDATED = 'billing.updated',
  PUBLICATION_UPDATED = 'publication.updated',
}
