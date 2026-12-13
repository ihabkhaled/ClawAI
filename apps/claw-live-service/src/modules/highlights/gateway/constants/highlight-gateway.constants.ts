/**
 * The highlight worker gateway (ADR-237): the only HTTP surface the worker may call. Served by the
 * API role under `internal/`, which nginx never routes; opened by HIGHLIGHT_WORKER_TOKEN alone.
 */

export const HIGHLIGHT_GATEWAY_CONTROLLER_PATH = 'internal/highlight-worker';
export const HIGHLIGHT_GATEWAY_URL_PREFIX = `/api/v1/${HIGHLIGHT_GATEWAY_CONTROLLER_PATH}`;
/** Its own scheme, so the worker token can never be sent where a service token is expected. */
export const HIGHLIGHT_GATEWAY_AUTH_SCHEME = 'HighlightWorker ';
/** A longer Authorization header is not compared. */
export const HIGHLIGHT_GATEWAY_MAX_AUTHORIZATION_CHARS = 1_024;

export const HIGHLIGHT_GATEWAY_PATHS = {
  ping: 'ping',
  chargeOpen: 'charges/open',
  chargeCommit: 'charges/commit',
  chargeAbort: 'charges/abort',
  platformModel: 'models/platform',
  pickedModel: 'models/picked',
  research: 'research/search',
  speech: 'speech/transcribe',
  sourceFetchReady: 'source/fetch-ready',
  sourceLink: 'source/link',
  eventPublish: 'events/publish',
  eventDiscard: 'events/discard',
} as const;

/** Body ceilings by route prefix, in bytes. Anything not listed takes the smallest. */
export const HIGHLIGHT_GATEWAY_BODY_LIMITS: ReadonlyArray<readonly [string, number]> = [
  // 16 images of 4 MiB together as base64 (about 5.3 MiB), plus a judge prompt of at most 36,000 characters.
  ['/models/', 6 * 1024 * 1024],
  // A 2 MB WAV chunk as base64.
  ['/speech/', 3 * 1024 * 1024],
  ['/events/', 32 * 1024],
];
export const HIGHLIGHT_GATEWAY_DEFAULT_BODY_LIMIT = 8 * 1024;

export const HIGHLIGHT_GATEWAY_ID_MAX_CHARS = 128;
export const HIGHLIGHT_GATEWAY_OWNER_MAX_CHARS = 200;
export const HIGHLIGHT_GATEWAY_CHARGE_KEY_MAX_CHARS = 128;
export const HIGHLIGHT_GATEWAY_AMOUNT_PATTERN = /^(?:0|[1-9]\d{0,11})$/u;
export const HIGHLIGHT_GATEWAY_ANALYSIS_KEY_PATTERN =
  /^hl:(?<jobId>[\w-]{1,128}):analysis:(?<start>\d{1,6})-(?<end>\d{1,6})$/u;
export const HIGHLIGHT_GATEWAY_RENDER_KEY_PATTERN =
  /^hl:(?<renditionId>[\w-]{1,128}):(?<version>\d{1,3})$/u;
export const HIGHLIGHT_GATEWAY_UNIT_KEY_PATTERN = /^[\w:-]{1,64}$/u;
/** The COPY unit of one clip's research (`research:<rank>`): the only COPY unit a platform call may name. */
export const HIGHLIGHT_GATEWAY_CLIP_RESEARCH_UNIT_PATTERN = /^research:\d{1,4}$/u;
export const HIGHLIGHT_GATEWAY_BATCH_SUFFIX_PATTERN = /^\d{1,4}$/u;
export const HIGHLIGHT_GATEWAY_CAPTION_SUFFIX_PATTERN = /^\d{1,2}:\d{1,5}$/u;
export const HIGHLIGHT_GATEWAY_QUERY_MAX_CHARS = 400;
export const HIGHLIGHT_GATEWAY_EVENT_TEXT_MAX_CHARS = 2_048;
export const HIGHLIGHT_GATEWAY_MAX_RENDITIONS_PER_EVENT = 4;
export const HIGHLIGHT_GATEWAY_MAX_NOTES = 30;
/** The tallest and shortest source a vendor link may be asked for (the paid service offers 360p to 1080p). */
// invariant(provider-limit): the qualities the paid service sells; a value outside them is refused at the edge.
export const HIGHLIGHT_GATEWAY_SOURCE_MIN_HEIGHT = 360;
// invariant(provider-limit): the tallest quality the paid service sells.
export const HIGHLIGHT_GATEWAY_SOURCE_MAX_HEIGHT = 1080;

/** A frame about a job whose lease just ended is still accepted for this long. */
export const HIGHLIGHT_GATEWAY_EVENT_AFTER_RELEASE_MS = 5 * 60_000;

/**
 * Per-job ceilings on platform-paid work, which the user's approved maximum does not cover. Each is
 * far above what the pipeline asks for (retries included); they bound a worker that was taken over.
 * Model calls: a base plus so many a source minute and a clip. Speech: attempts per piece the
 * source can make (`maxHighlightPieces`). Search: the pipeline's most queries times its unit attempts, with margin.
 */
export const HIGHLIGHT_GATEWAY_PLATFORM_CALLS_BASE = 60;
export const HIGHLIGHT_GATEWAY_PLATFORM_CALLS_PER_MINUTE = 8;
export const HIGHLIGHT_GATEWAY_PLATFORM_CALLS_PER_CLIP = 40;
export const HIGHLIGHT_GATEWAY_SPEECH_ATTEMPTS_PER_PIECE = 4;
export const HIGHLIGHT_GATEWAY_COUNTER_KEY_PREFIX = 'claw:highlight:gateway:';
export const HIGHLIGHT_GATEWAY_COUNTER_TTL_SECONDS = 7 * 24 * 60 * 60;

/** The worker's timeouts, each above what the API itself may take for that operation. */
export const HIGHLIGHT_GATEWAY_CHARGE_TIMEOUT_MS = 45_000;
export const HIGHLIGHT_GATEWAY_PLATFORM_TIMEOUT_MS = 16 * 60_000;
export const HIGHLIGHT_GATEWAY_PICKED_TIMEOUT_MS = 21 * 60_000;
export const HIGHLIGHT_GATEWAY_RESEARCH_TIMEOUT_MS = 60_000;
export const HIGHLIGHT_GATEWAY_SPEECH_TIMEOUT_MS = 75_000;
// invariant(wire): one cheap read of two settings in the API role; longer is an API that is down.
export const HIGHLIGHT_GATEWAY_SOURCE_READY_TIMEOUT_MS = 10_000;
// invariant(wire): above the paid service's own wait bound (300 s, a setting), so the worker never gives up first and pays for a link it never reads.
export const HIGHLIGHT_GATEWAY_SOURCE_LINK_TIMEOUT_MS = 330_000;
export const HIGHLIGHT_GATEWAY_EVENT_TIMEOUT_MS = 5_000;
export const HIGHLIGHT_GATEWAY_PING_TIMEOUT_MS = 5_000;
/** Waits before a charge step whose answer was lost is asked again. Each step is idempotent. */
export const HIGHLIGHT_GATEWAY_RETRY_DELAYS_MS: readonly number[] = [250, 1_000, 3_000];
/** A reply longer than this is not read. */
export const HIGHLIGHT_GATEWAY_MAX_REPLY_BYTES = 4 * 1024 * 1024;
