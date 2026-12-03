import type {
  HighlightGoogleEndpoints,
  HighlightYoutubeTimings,
} from '../types/highlight-google.types';

/** Injection token of the Google addresses. Only a spec replaces them: no env var, no admin field. */
export const HIGHLIGHT_YOUTUBE_ENDPOINTS = Symbol('HIGHLIGHT_YOUTUBE_ENDPOINTS');
/** Injection token of the waits and sizes; specs shrink them. */
export const HIGHLIGHT_YOUTUBE_TIMINGS = Symbol('HIGHLIGHT_YOUTUBE_TIMINGS');

export const HIGHLIGHT_DEFAULT_GOOGLE_ENDPOINTS: HighlightGoogleEndpoints = {
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  tokenInfoUrl: 'https://oauth2.googleapis.com/tokeninfo',
  apiOrigin: 'https://www.googleapis.com',
  uploadOrigin: 'https://www.googleapis.com',
};

export const HIGHLIGHT_DEFAULT_YOUTUBE_TIMINGS: HighlightYoutubeTimings = {
  tickMs: 15_000,
  requestTimeoutMs: 20_000,
  /** Below the upload lease, so a holder renews it before it can expire. */
  chunkTimeoutMs: 180_000,
  /** A multiple of 256 KiB, as the resumable protocol requires. */
  chunkBytes: 8 * 1024 * 1024,
  retryBaseMs: 1000,
  retryMaxMs: 60_000,
  refreshWaitMs: 500,
};

/**
 * `youtube.upload` inserts a video; `youtube.readonly` reads the caller's own channel and the
 * processing status of an uploaded video. Neither can change a video afterwards (`videos.update`
 * needs `youtube`, `youtube.force-ssl` or `youtubepartner`).
 */
export const HIGHLIGHT_YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
export const HIGHLIGHT_YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const HIGHLIGHT_YOUTUBE_SCOPES: readonly string[] = [
  HIGHLIGHT_YOUTUBE_UPLOAD_SCOPE,
  HIGHLIGHT_YOUTUBE_READONLY_SCOPE,
];

/**
 * The experimental "Download your public YouTube videos" permission (owner decision 2026-12-02).
 * Google's console offers it but its published API definition does not list it and no published
 * method accepts it. It is only ever asked for as an optional extra, behind the policy switch
 * `youtubeDownloadScopeEnabled` (off by default), and nothing in ClawAI calls any address with it.
 */
export const HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.download';

/** The only redirect address accepted: `https://<CLAW_HOSTNAME>` plus this. */
export const HIGHLIGHT_YOUTUBE_CALLBACK_PATH = '/highlights/youtube/callback';

export const HIGHLIGHT_YOUTUBE_APP_ID = 'singleton';
export const HIGHLIGHT_OAUTH_RANDOM_BYTES = 32;
export const HIGHLIGHT_OAUTH_STATE_TTL_MS = 10 * 60_000;
export const HIGHLIGHT_YOUTUBE_MAX_ACCOUNTS = 5;
export const HIGHLIGHT_CHANNEL_TITLE_MAX_CHARS = 100;
export const HIGHLIGHT_CHANNEL_LOCK_PREFIX = 'highlight:youtube:channel:';

export const HIGHLIGHT_ACCESS_TOKEN_MARGIN_MS = 60_000;
export const HIGHLIGHT_ACCESS_TOKEN_CACHE_MAX = 1000;
export const HIGHLIGHT_REFRESH_LEASE_MS = 30_000;
export const HIGHLIGHT_REFRESH_WAIT_TRIES = 10;

/**
 * A disconnected grant is retried this long, then its sealed token is destroyed anyway. The data of
 * a revoked consent must be gone within 7 days (YouTube policy III.D.2), so this stays a day under.
 */
export const HIGHLIGHT_REVOCATION_DEADLINE_MS = 6 * 24 * 60 * 60_000;
export const HIGHLIGHT_REVOCATION_RETRY_MS = 60 * 60_000;
/** A grant revoked during an account deletion is tried this many times in the request. */
export const HIGHLIGHT_PURGE_REVOKE_TRIES = 3;
/** Stored channel data is checked weekly and removed when it could not be checked for 25 days. */
export const HIGHLIGHT_ACCOUNT_VERIFY_AFTER_MS = 7 * 24 * 60 * 60_000;
export const HIGHLIGHT_ACCOUNT_VERIFY_RETRY_MS = 60 * 60_000;
export const HIGHLIGHT_ACCOUNT_PURGE_AFTER_MS = 25 * 24 * 60 * 60_000;
export const HIGHLIGHT_ACCOUNT_BATCH = 5;
/**
 * An uploaded video's id and what YouTube said about it (policy III.E.4: refresh or delete within
 * 30 days): asked about again after a week, deleted when nobody could confirm it for 25 days.
 */
export const HIGHLIGHT_VIDEO_DATA_REFRESH_AFTER_MS = 7 * 24 * 60 * 60_000;
export const HIGHLIGHT_VIDEO_DATA_PURGE_AFTER_MS = 25 * 24 * 60 * 60_000;
export const HIGHLIGHT_VIDEO_DATA_RETRY_MS = 60 * 60_000;
/** Due uploads looked at per pass, so ones tried recently never starve the rest. */
export const HIGHLIGHT_VIDEO_DATA_CANDIDATES = 200;
/** Due channels looked at per pass, so ones tried recently never starve the rest. */
export const HIGHLIGHT_ACCOUNT_VERIFY_CANDIDATES = 100;

/** AAD prefixes: a sealed value opens only for the row and user it was sealed for. */
export const HIGHLIGHT_AAD_CLIENT_SECRET = 'highlight-youtube-app';
export const HIGHLIGHT_AAD_REFRESH_TOKEN = 'highlight-youtube-account';
export const HIGHLIGHT_AAD_VERIFIER = 'highlight-youtube-oauth';
export const HIGHLIGHT_AAD_SESSION = 'highlight-youtube-session';

export const HIGHLIGHT_YOUTUBE_REAUTH_LINK = '/highlights?panel=youtube';
export const HIGHLIGHT_YOUTUBE_REAUTH_KEY_PREFIX = 'hl-yt-reauth:';

export const HIGHLIGHT_OAUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
export const HIGHLIGHT_PUBLISH_THROTTLE = { default: { limit: 20, ttl: 60_000 } };
/** The picker's own-uploads list: a page is about 3 quota units, so a user pages at human speed. */
export const HIGHLIGHT_OWN_VIDEOS_THROTTLE = { default: { limit: 30, ttl: 60_000 } };
/** Videos per page of the picker (the Data API allows 50; 25 keeps a page at about 3 quota units). */
export const HIGHLIGHT_OWN_VIDEOS_PAGE_SIZE = 25;
export const HIGHLIGHT_VIDEO_TITLE_MAX_CHARS = 200;
/** Google's own page token, passed back untouched: word characters, `-` and `=`, bounded. */
export const HIGHLIGHT_PAGE_TOKEN_PATTERN = /^[\w=-]{1,200}$/u;
/** Seconds per unit of an ISO 8601 duration (`P1DT2H3M4S`): the date half names days, the time half the rest. */
export const HIGHLIGHT_ISO_DATE_UNIT_SECONDS: ReadonlyMap<string, number> = new Map([
  ['D', 86_400],
]);
export const HIGHLIGHT_ISO_TIME_UNIT_SECONDS: ReadonlyMap<string, number> = new Map([
  ['H', 3600],
  ['M', 60],
  ['S', 1],
]);
export const HIGHLIGHT_ISO_DURATION_MAX_CHARS = 32;
export const HIGHLIGHT_ISO_DURATION_MAX_DIGITS = 4;

export const HIGHLIGHT_ADMIN_CLIENT_ID_PATTERN = /^[\w.-]{1,256}$/u;
/** Printable ASCII with no space. */
export const HIGHLIGHT_PRINTABLE_TOKEN_PATTERN = /^[!-~]+$/u;
export const HIGHLIGHT_OAUTH_STATE_PATTERN = /^[\w-]{1,128}$/u;
export const HIGHLIGHT_CHANNEL_ID_PATTERN = /^[\w-]{1,64}$/u;
export const HIGHLIGHT_VIDEO_ID_PATTERN = /^[\w-]{1,64}$/u;
export const HIGHLIGHT_OAUTH_CODE_MAX_CHARS = 2048;
export const HIGHLIGHT_OAUTH_TOKEN_MAX_CHARS = 4096;
export const HIGHLIGHT_CONSENT_VERSION_MAX_CHARS = 64;
export const HIGHLIGHT_CLIENT_SECRET_MAX_CHARS = 256;
export const HIGHLIGHT_REDIRECT_URI_MAX_CHARS = 2048;
