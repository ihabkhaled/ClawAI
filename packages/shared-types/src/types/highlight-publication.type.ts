import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightPublicationStatus } from '../enums/highlight-publication-status.enum';
import type { HighlightRenditionAspect } from '../enums/highlight-rendition-aspect.enum';
import type { HighlightVisibility } from '../enums/highlight-visibility.enum';

/** `POST /highlights/clips/:id/publications` (header `Idempotency-Key` required). */
export type HighlightCreatePublicationRequest = {
  accountId: string;
  aspect: HighlightRenditionAspect;
  visibility: HighlightVisibility;
  /** The three declarations are required and have no default. */
  madeForKids: boolean;
  paidPromotion: boolean;
  syntheticMedia: boolean;
  notifySubscribers?: boolean;
};

/** `POST /highlights/jobs/:id/publications`: the same choices for many clips. */
export type HighlightCreateJobPublicationsRequest = HighlightCreatePublicationRequest & {
  /** Absent = every READY clip of the job. */
  clipIds?: string[];
};

/** `POST /highlights/publications/:id/retry` */
export type HighlightRetryPublicationRequest = {
  /** Required when the status is OUTCOME_UNKNOWN. */
  acceptDuplicateRisk?: boolean;
};

/**
 * `POST /highlights/publications/:id/visibility` (only before the upload starts, and only for an
 * upload made by hand).
 */
export type HighlightPublicationVisibilityRequest = {
  visibility: HighlightVisibility;
};

export type HighlightPublicationView = {
  id: string;
  jobId: string;
  clipId: string;
  renditionId: string;
  accountId: string | null;
  channelTitle: string | null;
  aspect: HighlightRenditionAspect;
  status: HighlightPublicationStatus;
  visibility: HighlightVisibility;
  /**
   * True for an upload a job's auto-upload queued. It is always PRIVATE, whatever the job asked
   * for, and its visibility cannot be changed here (the user changes it on YouTube). An upload made
   * by hand keeps the visibility the user chose.
   */
  isAutomatic: boolean;
  madeForKids: boolean;
  paidPromotion: boolean;
  syntheticMedia: boolean;
  videoId: string | null;
  /**
   * True once ClawAI deleted the stored video id (YouTube allows 30 days without a refresh). The
   * video was received, so the upload is never retried.
   */
  videoIdRemoved: boolean;
  progressPercent: number;
  errorCode: HighlightErrorCode | null;
  /** When a waiting upload is tried again. */
  nextAttemptAt: string | null;
  createdAt: string;
  publishedAt: string | null;
};

export type HighlightPublicationListResponse = {
  items: HighlightPublicationView[];
};
