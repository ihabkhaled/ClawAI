import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightPublicationStatus } from '../enums/highlight-publication-status.enum';
import type { HighlightRenditionAspect } from '../enums/highlight-rendition-aspect.enum';
import type { HighlightVisibility } from '../enums/highlight-visibility.enum';

/** One clip's own publish time, replacing the computed one. */
export type HighlightPublishScheduleTime = {
  clipId: string;
  /** ISO-8601 with an offset or `Z`. */
  publishAt: string;
};

/**
 * Spaced publishing (ADR-313). A clip goes public at its `times` entry, else at
 * `startAt + index * gapMinutes`, `index` counting the published clips in the job's clip order.
 * The server refuses the whole request (HIGHLIGHT_SCHEDULE_*) when any time breaks a rule.
 */
export type HighlightPublishSchedule = {
  /** ISO-8601 with an offset or `Z`. */
  startAt: string;
  /** Whole minutes, at least 1 and at most the policy's `youtubeScheduleMaxGapMinutes`. */
  gapMinutes: number;
  times?: HighlightPublishScheduleTime[];
};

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
  /** Absent = publish as soon as it is uploaded. Needs `visibility: PUBLIC`. */
  schedule?: HighlightPublishSchedule;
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

/** `POST /highlights/publications/:id/visibility` (only before the upload starts). */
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
   * True for an upload a job's auto-upload queued. It goes out with the visibility the user chose
   * for the job (default PRIVATE, ADR-270), like an upload made by hand.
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
  /**
   * When a scheduled upload goes public; null when it was not scheduled or is not PUBLIC (the time
   * is kept and comes back with PUBLIC). It moves later when the upload itself starts late. In the
   * future, a PUBLISHED upload is only scheduled, not yet public.
   */
  publishAt: string | null;
};

export type HighlightPublicationListResponse = {
  items: HighlightPublicationView[];
};
