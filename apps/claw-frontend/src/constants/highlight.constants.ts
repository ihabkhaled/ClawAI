import {
  HighlightRenditionAspect,
  HighlightClipFraming,
  HighlightErrorCode,
  HighlightJobStatus,
  HighlightPublicationStatus,
} from '@claw/shared-types';

import { HighlightWalletScope } from '@/enums/highlight.enum';

/** Mirrors of the server limits. Title: code points. Description: UTF-8 bytes. */
export const HIGHLIGHT_TITLE_LIMIT_CHARS = 100;
export const HIGHLIGHT_DESCRIPTION_LIMIT_BYTES = 5000;
export const HIGHLIGHT_TAGS_LIMIT_CHARS = 500;
export const HIGHLIGHT_URL_LIMIT_CHARS = 2048;

/** The shapes and framings a new cut of a clip can have (ADR-280). */
export const HIGHLIGHT_RECUT_ASPECTS: readonly HighlightRenditionAspect[] = [
  HighlightRenditionAspect.PORTRAIT,
  HighlightRenditionAspect.SQUARE,
  HighlightRenditionAspect.LANDSCAPE,
];
export const HIGHLIGHT_RECUT_FRAMINGS: readonly HighlightClipFraming[] = [
  HighlightClipFraming.FILL,
  HighlightClipFraming.FIT,
];
/** One part of `h:mm:ss`. */
export const HIGHLIGHT_TIME_PART_PATTERN = /^\d[\d.]{0,8}$/u;
/** The server's bound on `settings.styleInstructions`. */
export const HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS = 500;
/** `/highlights/new?retry=<jobId>` opens the wizard filled in from that job. */
export const HIGHLIGHT_RETRY_PARAM = 'retry';

/** `/api/v1/highlights/**` (architecture contract section 2.7). */
export const HIGHLIGHT_API = {
  CONFIG: '/highlights/config',
  PROBE: '/highlights/sources/probe',
  UPLOADS: '/highlights/uploads',
  UPLOAD: (id: string): string => `/highlights/uploads/${encodeURIComponent(id)}`,
  UPLOAD_CHUNK: (id: string, index: number): string =>
    `/highlights/uploads/${encodeURIComponent(id)}/chunks/${String(index)}`,
  UPLOAD_COMPLETE: (id: string): string => `/highlights/uploads/${encodeURIComponent(id)}/complete`,
  ESTIMATES: '/highlights/estimates',
  MODEL_ELIGIBILITY: '/highlights/models/eligibility',
  JOBS: '/highlights/jobs',
  JOB: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}`,
  JOB_STREAM: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/stream`,
  JOB_CANCEL: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/cancel`,
  JOB_RESUME: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/resume`,
  /** The same failed job goes on from where it stopped (ADR-270 amendment). */
  JOB_CONTINUE: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/continue`,
  JOB_RIGHTS: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/rights`,
  JOB_RETRY_DRAFT: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/retry-draft`,
  JOB_CLIPS: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/clips`,
  // Moments below the quality bar, made into a clip only when picked (owner decision 8).
  JOB_MAYBES: (id: string): string => `/highlights/jobs/${encodeURIComponent(id)}/maybes`,
  JOB_MAYBE_PICK: (id: string, candidateId: string): string =>
    `/highlights/jobs/${encodeURIComponent(id)}/maybes/${encodeURIComponent(candidateId)}/pick`,
  JOB_PUBLICATIONS: (id: string): string =>
    `/highlights/jobs/${encodeURIComponent(id)}/publications`,
  CLIP: (id: string): string => `/highlights/clips/${encodeURIComponent(id)}`,
  CLIP_EDITS: (id: string): string => `/highlights/clips/${encodeURIComponent(id)}/edits`,
  CLIP_MEDIA_TOKENS: (id: string): string =>
    `/highlights/clips/${encodeURIComponent(id)}/media-tokens`,
  CLIP_PUBLICATIONS: (id: string): string =>
    `/highlights/clips/${encodeURIComponent(id)}/publications`,
  PUBLICATION_CANCEL: (id: string): string =>
    `/highlights/publications/${encodeURIComponent(id)}/cancel`,
  PUBLICATION_RETRY: (id: string): string =>
    `/highlights/publications/${encodeURIComponent(id)}/retry`,
  PUBLICATION_VISIBILITY: (id: string): string =>
    `/highlights/publications/${encodeURIComponent(id)}/visibility`,
  YOUTUBE_ACCOUNTS: '/highlights/youtube/accounts',
  /** The connected channel's own uploads, one page at a time (ADR-260). */
  YOUTUBE_VIDEOS: '/highlights/youtube/videos',
  /** The same channel's finished live streams, same page shape (ADR-260). */
  YOUTUBE_LIVE_STREAMS: '/highlights/youtube/live-streams',
  YOUTUBE_ACCOUNT: (id: string): string => `/highlights/youtube/accounts/${encodeURIComponent(id)}`,
  YOUTUBE_OAUTH_START: '/highlights/youtube/oauth/start',
  YOUTUBE_OAUTH_COMPLETE: '/highlights/youtube/oauth/complete',
  ADMIN_OVERVIEW: '/highlights/admin/overview',
  ADMIN_JOBS: '/highlights/admin/jobs',
  ADMIN_JOB_STOP: (id: string): string => `/highlights/admin/jobs/${encodeURIComponent(id)}/stop`,
  ADMIN_POLICY: '/highlights/admin/policy',
  ADMIN_POLICY_ROLLBACK: '/highlights/admin/policy/rollback',
  ADMIN_YOUTUBE_APP: '/highlights/admin/youtube-app',
  ADMIN_TIKTOK_APP: '/highlights/admin/tiktok-app',
  /** The caller's TikTok accounts and posts (ADR-314). */
  TIKTOK_ACCOUNTS: '/highlights/tiktok/accounts',
  TIKTOK_ACCOUNT: (id: string): string => `/highlights/tiktok/accounts/${encodeURIComponent(id)}`,
  TIKTOK_CREATOR_INFO: (id: string): string =>
    `/highlights/tiktok/accounts/${encodeURIComponent(id)}/creator-info`,
  TIKTOK_OAUTH_START: '/highlights/tiktok/oauth/start',
  TIKTOK_OAUTH_COMPLETE: '/highlights/tiktok/oauth/complete',
  TIKTOK_POSTS: '/highlights/tiktok/posts',
  TIKTOK_POST_CANCEL: (id: string): string =>
    `/highlights/tiktok/posts/${encodeURIComponent(id)}/cancel`,
  JOB_TIKTOK_POSTS: (id: string): string =>
    `/highlights/jobs/${encodeURIComponent(id)}/tiktok/posts`,
  ADMIN_SOURCE_FETCH: '/highlights/admin/source-fetch',
  ADMIN_SOURCE_FETCH_TEST: '/highlights/admin/source-fetch/test',
  ADMIN_USER_USAGE: (userId: string): string =>
    `/highlights/admin/users/${encodeURIComponent(userId)}/usage`,
} as const;

export const HIGHLIGHT_IDEMPOTENCY_HEADER = 'Idempotency-Key';

/** The only shape of a playable or downloadable media URL the server hands out. */
export const HIGHLIGHT_MEDIA_PATH_PREFIX = '/api/v1/highlights/media/';

export const HIGHLIGHT_JOB_PAGE_SIZE = 20;

/** Rows per page of the owner's "Previous jobs" tab. Mirrors the admin Jobs tab's own sizes. */
export const HIGHLIGHT_PREVIOUS_JOB_PAGE_SIZES: readonly number[] = [10, 20, 50];
export const HIGHLIGHT_PREVIOUS_JOB_DEFAULT_PAGE_SIZE = 20;
/** The server's limit on `search` (`GET /highlights/jobs`). */
export const HIGHLIGHT_PREVIOUS_JOB_SEARCH_MAX_CHARS = 200;
export const HIGHLIGHT_PREVIOUS_JOB_SEARCH_DEBOUNCE_MS = 300;

export const HIGHLIGHT_MS_PER_MINUTE = 60_000;
export const HIGHLIGHT_MS_PER_HOUR = 3_600_000;
export const HIGHLIGHT_MS_PER_DAY = 86_400_000;
/** How often the time left to download is rewritten. */
export const HIGHLIGHT_DEADLINE_TICK_MS = 10_000;
/** The longest delay a browser timer takes. */
export const HIGHLIGHT_MAX_TIMER_MS = 2_147_483_647;

/** Polling when the live stream is lost, and for waiting uploads. Always bounded. */
export const HIGHLIGHT_POLL_MS = 10_000;
export const HIGHLIGHT_POLL_MAX_ATTEMPTS = 360;

export const HIGHLIGHT_SSE_OPTIONS = { jitterRatio: 0.3, resetAttemptsAfterLive: true } as const;

/** Media tokens live 10 minutes; a new one is asked for before that. */
export const HIGHLIGHT_MEDIA_TOKEN_STALE_MS = 8 * 60_000;

/** A fresh media URL is asked for this many times after a playback error. */
export const HIGHLIGHT_MEDIA_RETRY_LIMIT = 1;

export const HIGHLIGHT_POSTER_ROOT_MARGIN = '200px';

export const HIGHLIGHT_ACTIVITY_LIMIT = 30;

/** A maybe can be picked only while the job is finished: the server renders it as a new run. */
export const HIGHLIGHT_MAYBE_FINISHED_STATUSES: ReadonlySet<HighlightJobStatus> = new Set([
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
]);

export const HIGHLIGHT_TERMINAL_JOB_STATUSES: ReadonlySet<HighlightJobStatus> = new Set([
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
  HighlightJobStatus.FAILED,
  HighlightJobStatus.CANCELLED,
]);

/** Jobs the owner may still cancel. */
export const HIGHLIGHT_CANCELLABLE_JOB_STATUSES: ReadonlySet<HighlightJobStatus> = new Set([
  HighlightJobStatus.QUEUED,
  HighlightJobStatus.RUNNING,
  HighlightJobStatus.PAUSED_CREDITS,
]);

/** Uploads that can still change without the user doing anything. */
export const HIGHLIGHT_ACTIVE_PUBLICATION_STATUSES: ReadonlySet<HighlightPublicationStatus> =
  new Set([
    HighlightPublicationStatus.QUEUED,
    HighlightPublicationStatus.WAITING_QUOTA,
    HighlightPublicationStatus.UPLOADING,
    HighlightPublicationStatus.PROCESSING,
  ]);

/** An upload in one of these will not go public at its set time, so no time is shown. */
export const HIGHLIGHT_UNSCHEDULED_PUBLICATION_STATUSES: ReadonlySet<HighlightPublicationStatus> =
  new Set([
    HighlightPublicationStatus.FAILED,
    HighlightPublicationStatus.CANCELLED,
    HighlightPublicationStatus.OUTCOME_UNKNOWN,
  ]);

export const HIGHLIGHT_CANCELLABLE_PUBLICATION_STATUSES: ReadonlySet<HighlightPublicationStatus> =
  new Set([
    HighlightPublicationStatus.QUEUED,
    HighlightPublicationStatus.WAITING_QUOTA,
    HighlightPublicationStatus.UPLOADING,
  ]);

export const HIGHLIGHT_RETRYABLE_PUBLICATION_STATUSES: ReadonlySet<HighlightPublicationStatus> =
  new Set([HighlightPublicationStatus.FAILED, HighlightPublicationStatus.OUTCOME_UNKNOWN]);

/**
 * The server counts the last part as sent before it goes out, and rounds the share down: at 100 the
 * whole file is on its way and a cancel is refused (YouTube may already have the video).
 */
export const HIGHLIGHT_UPLOAD_ALL_SENT_PERCENT = 100;

/** Visibility can change only before the upload starts (scope youtube.upload). */
export const HIGHLIGHT_VISIBILITY_EDITABLE_STATUSES: ReadonlySet<HighlightPublicationStatus> =
  new Set([HighlightPublicationStatus.QUEUED, HighlightPublicationStatus.WAITING_QUOTA]);

export const HIGHLIGHT_GOOGLE_AUTH_ORIGIN = 'https://accounts.google.com';
export const HIGHLIGHT_YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms';
export const HIGHLIGHT_GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy';
export const HIGHLIGHT_GOOGLE_ACCESS_URL =
  'https://security.google.com/settings/security/permissions';
export const HIGHLIGHT_YOUTUBE_WATCH_URL = 'https://www.youtube.com/watch?v=';
export const HIGHLIGHT_YOUTUBE_STUDIO_URL = 'https://studio.youtube.com/video/';

/** A YouTube video id: letters, digits, `-` and `_` only. */
export const HIGHLIGHT_VIDEO_ID_PATTERN = /^[\w-]{1,64}$/u;

export const HIGHLIGHT_YOUTUBE_CALLBACK_PATH = '/highlights/youtube/callback';

/** The OAuth `error` value Google sends when the user refuses consent. */
export const HIGHLIGHT_OAUTH_DENIED_ERROR = 'access_denied';

/** `?panel=youtube` (notification YOUTUBE_REAUTH_REQUIRED links here). */
export const HIGHLIGHTS_PANEL_PARAM = 'panel';
export const HIGHLIGHTS_YOUTUBE_PANEL = 'youtube';
export const HIGHLIGHTS_YOUTUBE_PANEL_ID = 'highlights-youtube';

export const HIGHLIGHT_DRAFT_STORAGE_PREFIX = 'claw.highlights.draft.';

/** The prefix the connector catalog puts on some model keys; it is not shown. */
export const HIGHLIGHT_MODEL_KEY_PREFIX = 'models/';

/** The strings of a job's wallet charge, by where they are written. */
export const HIGHLIGHT_WALLET_KEYS: Readonly<
  Record<
    HighlightWalletScope,
    Record<'charged' | 'covered' | 'nothing' | 'unknown' | 'refunded' | 'refundPending', string>
  >
> = {
  [HighlightWalletScope.LIST]: {
    charged: 'highlights.list.spent',
    covered: 'highlights.list.spentCovered',
    nothing: 'highlights.list.spentNothing',
    unknown: 'highlights.list.spentUnknown',
    refunded: 'highlights.list.refunded',
    refundPending: 'highlights.list.refundPending',
  },
  [HighlightWalletScope.JOB]: {
    charged: 'highlights.job.walletCharged',
    covered: 'highlights.job.walletCovered',
    nothing: 'highlights.job.walletNothing',
    unknown: 'highlights.job.walletUnknown',
    refunded: 'highlights.job.walletRefunded',
    refundPending: 'highlights.job.walletRefundPending',
  },
};

/**
 * A failure of the picker's list that is about the channel itself is said with the usual sentence
 * (connect again); any other failure is "your videos could not be loaded" (ADR-260).
 */
export const HIGHLIGHT_PICKER_CHANNEL_ERROR_CODES: ReadonlySet<string> = new Set([
  HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED,
  HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND,
]);

/** How long the browser waits for a link check: our own attempts and then the paid service's answer. */
// invariant(wire): must outlast the server's 55 s plus the paid service's wait; nginx allows the same 200 s.
export const HIGHLIGHT_PROBE_REQUEST_TIMEOUT_MS = 200_000;
