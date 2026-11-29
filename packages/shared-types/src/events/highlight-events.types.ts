import type { HighlightJobStatus } from '../enums/highlight-job-status.enum';
import type { HighlightPublicationStatus } from '../enums/highlight-publication-status.enum';

/**
 * `highlight.job_finished`. One Highlight Studio job reached a terminal state.
 * Ids, status and counts only: never the source URL, a title, transcript text or
 * a token. Consumers must tolerate redelivery.
 */
export interface HighlightJobFinishedPayload {
  jobId: string;
  userId: string;
  status: HighlightJobStatus;
  clipsRequested: number;
  clipsReady: number;
  clipsFailed: number;
  startedAt: string | null;
  finishedAt: string;
  timestamp: string;
}

/**
 * `highlight.publication_finished`. One YouTube upload ended (PUBLISHED, FAILED,
 * OUTCOME_UNKNOWN or CANCELLED). Ids and status only. Consumers must tolerate
 * redelivery.
 */
export interface HighlightPublicationFinishedPayload {
  publicationId: string;
  jobId: string;
  clipId: string;
  userId: string;
  status: HighlightPublicationStatus;
  timestamp: string;
}
