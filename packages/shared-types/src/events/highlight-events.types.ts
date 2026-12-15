import type { HighlightFailureSide } from '../enums/highlight-failure-side.enum';
import type { HighlightStage } from '../enums/highlight-stage.enum';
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

/** One named reason a stage of a failed job failed. Codes, counts and the pick's own names only. */
export interface HighlightJobFailedReason {
  stage: HighlightStage;
  code: string;
  side: HighlightFailureSide;
  provider: string | null;
  model: string | null;
  count: number;
}

/**
 * `highlight.job_failed`. One Highlight Studio job ended FAILED on the SYSTEM side (ADR-305);
 * audit-service opens one system feedback ticket from it. Never a prompt, URL, title, transcript,
 * e-mail, key or provider text. At most 24 reasons. Consumers must tolerate redelivery.
 */
export interface HighlightJobFailedPayload {
  jobId: string;
  userId: string;
  failureCode: string;
  side: HighlightFailureSide;
  /** The first failed stage, or null when the job failed outside a stage. */
  stage: HighlightStage | null;
  planSlug: string;
  failureReasons: HighlightJobFailedReason[];
  failedAt: string;
}
