import { HighlightErrorCode, type HighlightSourceFetchQuality } from '@claw/shared-types';

// The paid fetch service for YouTube links our own server is refused on (ADR-302). Every number an
// operator may tune is a column of `highlight_source_fetch_config` with these defaults and bounds.

// invariant(provider-limit): another actor has another input and answer shape; swapping is a code change.
export const HIGHLIGHT_SOURCE_FETCH_API_ORIGIN = 'https://api.apify.com';
export const HIGHLIGHT_SOURCE_FETCH_FACTS_ACTOR = 'apidojo~youtube-scraper';
export const HIGHLIGHT_SOURCE_FETCH_LINK_ACTOR = 'coder2077~youtube-video-downloader';
export const HIGHLIGHT_SOURCE_FETCH_RUN_PATH = '/v2/acts/{actor}/run-sync-get-dataset-items';
export const HIGHLIGHT_SOURCE_FETCH_ACCOUNT_PATH = '/v2/users/me';

/** The qualities an administrator may choose, highest first (144p and 240p are below the 320x180 frame cells). */
export const HIGHLIGHT_SOURCE_FETCH_QUALITIES: readonly HighlightSourceFetchQuality[] = [
  1080, 720, 480, 360,
];

export const HIGHLIGHT_SOURCE_FETCH_DEFAULTS = {
  enabled: false,
  quality: 720,
  // invariant(db-column): the column default of highlight_source_fetch_config; the admin card edits the value.
  maxAttemptsPerJob: 2,
  // invariant(db-column): the column default of highlight_source_fetch_config; the admin card edits the value.
  maxCallsPerDay: 300,
  // invariant(db-column): the column default of highlight_source_fetch_config; the admin card edits the value.
  requestTimeoutSeconds: 120,
} as const satisfies {
  enabled: boolean;
  quality: HighlightSourceFetchQuality;
  maxAttemptsPerJob: number;
  maxCallsPerDay: number;
  requestTimeoutSeconds: number;
};

export const HIGHLIGHT_SOURCE_FETCH_BOUNDS = {
  // invariant(db-column): the CHECK constraint highlight_source_fetch_config_attempts_check.
  maxAttemptsPerJob: { min: 1, max: 5 },
  // invariant(db-column): the CHECK constraint highlight_source_fetch_config_calls_check.
  maxCallsPerDay: { min: 0, max: 100_000 },
  // invariant(db-column): the CHECK constraint highlight_source_fetch_config_timeout_check.
  requestTimeoutSeconds: { min: 30, max: 300 },
  // invariant(provider-limit): longer than any real token, short enough to refuse a pasted document.
  apiTokenMaxLength: 200,
} as const;

/** Our own attempt ended with one of these: only then is the paid service asked. */
export const HIGHLIGHT_SOURCE_FETCH_FALLBACK_CODES: ReadonlySet<HighlightErrorCode> = new Set([
  HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
]);

/** The row id of the singleton settings row. */
export const HIGHLIGHT_SOURCE_FETCH_CONFIG_ID = 'singleton';

/** The per-job counter name of the paid download links (HighlightGatewayCounterService). */
export const HIGHLIGHT_SOURCE_FETCH_LINK_COUNTER = 'source-link';
