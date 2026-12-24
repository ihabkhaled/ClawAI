import { HighlightModerationFlag } from '@claw/shared-types';

import { HighlightPublicationStatus } from '../../../../generated/prisma';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';

/** Uploads running at once on all replicas. One per channel. */
export const HIGHLIGHT_UPLOADS_GLOBAL = 2;
/** Refused claims after which a tick stops: other replicas hold the slots. */
export const HIGHLIGHT_CLAIM_MISSES_MAX = 5;
export const HIGHLIGHT_CLAIM_LOCK_KEY = 'highlight:youtube:claim';
export const HIGHLIGHT_UPLOAD_LEASE_MS = 5 * 60_000;
/** videos.insert sessions one publication may open: the first and two after an expired session. */
export const HIGHLIGHT_UPLOAD_MAX_SESSIONS = 3;
/** Network or server failures in a row before an upload is put back for later. */
export const HIGHLIGHT_UPLOAD_MAX_TRIES = 8;
export const HIGHLIGHT_UPLOAD_MAX_STALLS = 3;
/** Requests one run may make beyond two per chunk. Every loop over Google is bounded by this. */
export const HIGHLIGHT_UPLOAD_SPARE_STEPS = 40;
export const HIGHLIGHT_UPLOAD_QUEUE_EXPIRY_MS = 7 * 24 * 60 * 60_000;
export const HIGHLIGHT_UPLOAD_CANDIDATES = 500;
export const HIGHLIGHT_UPLOAD_SWEEP_BATCH = 50;
/** The most clips one request for a whole job takes (the policy's clip ceiling). */
export const HIGHLIGHT_PUBLISH_CLIP_IDS_MAX = 50;
export const HIGHLIGHT_STOP_PASSES = 3;
/** The columns that give up a lease. */
export const HIGHLIGHT_RELEASED_LEASE = { leaseOwner: null, leaseExpiresAt: null } as const;
export const HIGHLIGHT_CHANNEL_HOLD_MS = 24 * 60 * 60_000;
export const HIGHLIGHT_APP_HOLD_MS = 60 * 60_000;
/** A later try waits a quarter of the item's age, between these bounds. */
export const HIGHLIGHT_REQUEUE_MIN_MS = 60_000;
export const HIGHLIGHT_REQUEUE_MAX_MS = 60 * 60_000;
export const HIGHLIGHT_QUOTA_RESET_MARGIN_MS = 5 * 60_000;
export const HIGHLIGHT_QUOTA_RESET_STEP_MS = 60 * 60_000;
export const HIGHLIGHT_QUOTA_RESET_MAX_STEPS = 27;

export const HIGHLIGHT_PROCESSING_FIRST_POLL_MS = 60_000;
/** After this age a video still processing is handed to the user to check; polling stops. */
export const HIGHLIGHT_PROCESSING_GIVE_UP_MS = 9 * 24 * 60 * 60_000;
/** The most ids one videos.list call takes here. */
export const HIGHLIGHT_VIDEO_STATUS_BATCH = 50;

/** A finished event still refused for an upload this old is given up (later than any upload ends). */
export const HIGHLIGHT_FINISHED_GIVE_UP_MS = 10 * 24 * 60 * 60_000;

/** Auto-upload keys. `/` is not allowed in a user's Idempotency-Key, so the two never collide. */
/** One job uploads at most this many clips by itself, best rank first. More is published by hand. */
export const HIGHLIGHT_AUTO_UPLOAD_MAX_PER_JOB = 5;
/**
 * A clip a judge raised one of these concerns about waits for a person: it never uploads by itself.
 * A weak hook or a sponsor mention is a quality note, not a reason to hold it back.
 */
export const HIGHLIGHT_AUTO_BLOCKING_FLAGS: ReadonlySet<HighlightModerationFlag> = new Set([
  HighlightModerationFlag.NEEDS_CONTEXT,
  HighlightModerationFlag.MISLEADING_CUT,
  HighlightModerationFlag.MINOR_AT_RISK,
  HighlightModerationFlag.PRIVATE_INFO,
  HighlightModerationFlag.GRAPHIC,
  HighlightModerationFlag.SELF_HARM,
  HighlightModerationFlag.HATE_OR_HARASSMENT,
]);
export const HIGHLIGHT_PUBLISH_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;

/** An upload that can still start or is running. */
export const HIGHLIGHT_PENDING_PUBLICATION_STATUSES: readonly HighlightPublicationStatus[] = [
  HighlightPublicationStatus.QUEUED,
  HighlightPublicationStatus.WAITING_QUOTA,
  HighlightPublicationStatus.UPLOADING,
];

export const HIGHLIGHT_WAITING_PUBLICATION_STATUSES: readonly HighlightPublicationStatus[] = [
  HighlightPublicationStatus.QUEUED,
  HighlightPublicationStatus.WAITING_QUOTA,
];

export const HIGHLIGHT_RETRYABLE_STATUSES: readonly HighlightPublicationStatus[] = [
  HighlightPublicationStatus.FAILED,
  HighlightPublicationStatus.OUTCOME_UNKNOWN,
];

/**
 * A videos.insert refused for these opened no session and the upload then waits for hours, so it
 * does not count against HIGHLIGHT_UPLOAD_MAX_SESSIONS (the queue expiry bounds the retries).
 */
export const HIGHLIGHT_UNCOUNTED_SESSION_FAILURES: ReadonlySet<HighlightYoutubeFailure> = new Set([
  HighlightYoutubeFailure.PROJECT_QUOTA,
  HighlightYoutubeFailure.CHANNEL_LIMIT,
]);

/** Google may answer differently later: ask again, never send a second video. */
export const HIGHLIGHT_TRANSIENT_FAILURES: ReadonlySet<HighlightYoutubeFailure> = new Set([
  HighlightYoutubeFailure.TRANSIENT,
  HighlightYoutubeFailure.RATE_LIMITED,
]);

/**
 * Answers to a status question that say nothing about whether the video exists: once the last chunk
 * was sent, they end the upload as OUTCOME_UNKNOWN.
 */
export const HIGHLIGHT_INCONCLUSIVE_FAILURES: ReadonlySet<HighlightYoutubeFailure> = new Set([
  HighlightYoutubeFailure.REJECTED,
  HighlightYoutubeFailure.METADATA,
  HighlightYoutubeFailure.CHANNEL_UNUSABLE,
  HighlightYoutubeFailure.UNRECOGNIZED,
]);

export const HIGHLIGHT_YOUTUBE_SOURCE_DOMAINS: readonly string[] = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'googlevideo.com',
  'youtube.googleapis.com',
];
export const HIGHLIGHT_SOURCE_URL_CHECK_MAX_CHARS = 4096;

/** Advisory lock of one channel's publish times (ADR-313). */
export const HIGHLIGHT_SCHEDULE_LOCK_PREFIX = 'highlight-youtube-schedule:';
// invariant(unit): milliseconds in a minute.
export const HIGHLIGHT_SCHEDULE_MS_PER_MINUTE = 60_000;
// invariant(unit): milliseconds in a day.
export const HIGHLIGHT_SCHEDULE_MS_PER_DAY = 86_400_000;
