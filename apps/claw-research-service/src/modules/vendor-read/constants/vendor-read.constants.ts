import {
  PlatformReadKind,
  PlatformReadMode,
  VendorPlatform,
} from '../enums/platform-read-kind.enum';

// Shapes of the wire and of the safety check for vendor reads (ADR-309). Every number an admin tunes (money caps,
// results per platform, run timeout, text sizes) is a registry setting in `vendor-read.settings.ts`.

/** The mode each read kind is called in. */
export const PLATFORM_READ_MODE_OF: Readonly<Record<PlatformReadKind, PlatformReadMode>> = {
  [PlatformReadKind.YOUTUBE_TRANSCRIPT]: PlatformReadMode.LINK,
  [PlatformReadKind.YOUTUBE_COMMENTS]: PlatformReadMode.LINK,
  [PlatformReadKind.REDDIT_POST]: PlatformReadMode.LINK,
  [PlatformReadKind.PAGE_READER]: PlatformReadMode.LINK,
  [PlatformReadKind.YOUTUBE_SEARCH]: PlatformReadMode.SEARCH,
  [PlatformReadKind.REDDIT_SEARCH]: PlatformReadMode.SEARCH,
  [PlatformReadKind.TIKTOK_SEARCH]: PlatformReadMode.SEARCH,
  [PlatformReadKind.TELEGRAM_CHANNEL]: PlatformReadMode.SEARCH,
  [PlatformReadKind.THREADS_PROFILE]: PlatformReadMode.SEARCH,
  [PlatformReadKind.INSTAGRAM_PROFILE]: PlatformReadMode.SEARCH,
  [PlatformReadKind.X_PROFILE]: PlatformReadMode.SEARCH,
  [PlatformReadKind.SUBSTACK_POSTS]: PlatformReadMode.SEARCH,
  [PlatformReadKind.X_SEARCH]: PlatformReadMode.SEARCH,
  [PlatformReadKind.FACEBOOK_SEARCH]: PlatformReadMode.SEARCH,
  [PlatformReadKind.INSTAGRAM_HASHTAG]: PlatformReadMode.SEARCH,
  [PlatformReadKind.LINKEDIN_SEARCH]: PlatformReadMode.SEARCH,
};

/** Display name of a platform in a record and a result. */
export const VENDOR_PLATFORM_LABEL: ReadonlyMap<VendorPlatform, string> = new Map([
  [VendorPlatform.YOUTUBE, 'YouTube'],
  [VendorPlatform.REDDIT, 'Reddit'],
  [VendorPlatform.TIKTOK, 'TikTok'],
  [VendorPlatform.TELEGRAM, 'Telegram'],
  [VendorPlatform.THREADS, 'Threads'],
  [VendorPlatform.INSTAGRAM, 'Instagram'],
  [VendorPlatform.X, 'X'],
  [VendorPlatform.FACEBOOK, 'Facebook'],
  [VendorPlatform.LINKEDIN, 'LinkedIn'],
  [VendorPlatform.SUBSTACK, 'Substack'],
  [VendorPlatform.WEB, 'Web page'],
]);

/** The host(s) of a public link, per platform: a link on another host is never handed to a platform's row. */
export const VENDOR_PLATFORM_HOSTS: ReadonlyMap<VendorPlatform, readonly string[]> = new Map([
  [VendorPlatform.YOUTUBE, ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com']],
  [VendorPlatform.REDDIT, ['reddit.com', 'old.reddit.com', 'redd.it']],
  [VendorPlatform.TIKTOK, ['tiktok.com', 'vm.tiktok.com']],
  [VendorPlatform.TELEGRAM, ['t.me', 'telegram.me']],
  [VendorPlatform.THREADS, ['threads.net', 'threads.com']],
  [VendorPlatform.INSTAGRAM, ['instagram.com']],
  [VendorPlatform.X, ['x.com', 'twitter.com']],
  [VendorPlatform.FACEBOOK, ['facebook.com', 'fb.com', 'm.facebook.com', 'fb.watch']],
  [VendorPlatform.LINKEDIN, ['linkedin.com']],
  [VendorPlatform.SUBSTACK, ['substack.com']],
  [VendorPlatform.WEB, []],
]);

/** invariant(wire): an Apify actor id is `owner/name` (letters, digits, dot, dash, underscore) or the 17-character id. */
export const ACTOR_ID_PATTERN =
  /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}|[A-Za-z0-9]{17})$/u;

/** invariant(security): the two placeholders an actor input may hold, each as a whole JSON value and nothing else. */
export const ACTOR_PLACEHOLDER_QUERY = '{{query}}';
export const ACTOR_PLACEHOLDER_LIMIT = '{{limit}}';

/**
 * invariant(security): a property of an actor input, a request parameter or a field path named like this would carry
 * a login, a cookie, a session or a private-profile option. Public content only (ADR-309 item 2): refused on save.
 */
export const FORBIDDEN_CREDENTIAL_KEY_PATTERN =
  /cookie|session|token|passw|login|log_in|signin|sign_in|credential|secret|authoriz|bearer|apikey|api_key|private|proxyurl|proxy_url|customproxy|csrf|jwt/iu;

// invariant(security): the deepest an actor input or a config is walked before it is refused (bounds the work a hostile config can cause).
export const ACTOR_INPUT_MAX_DEPTH = 6;
// invariant(security): the most keys one actor input may hold before it is refused (bounds a hostile config).
export const ACTOR_INPUT_MAX_KEYS = 60;
// invariant(security): the longest string value in an actor input (a hostile config cannot smuggle a large body).
export const ACTOR_INPUT_MAX_STRING_CHARS = 500;
// invariant(security): the longest list in an actor input (bounds a hostile config).
export const ACTOR_INPUT_MAX_ARRAY_ITEMS = 20;

// invariant(security): the longest dotted field path a row may name (bounds a hostile config).
export const VENDOR_ITEM_PATH_MAX_CHARS = 200;
// invariant(security): the most items a row may ever be set to read, whatever an admin types (the live count is a registry setting).
export const VENDOR_ITEMS_HARD_MAX = 200;
/** invariant(wire): the most the vendor is allowed to charge a run, ever, whatever a row says (USD). */
export const ACTOR_MAX_CHARGE_USD_CEILING = 5;

/** invariant(provider-limit): the vendor's origin and paths. Another vendor is another adapter, not a setting. */
export const ACTOR_API_ORIGIN = 'https://api.apify.com';
export const ACTOR_START_PATH = '/v2/acts/{actor}/runs';
export const ACTOR_ACCOUNT_PATH = '/v2/users/me';
export const ACTOR_RUN_PATH = '/v2/actor-runs/{run}';
export const ACTOR_ABORT_PATH = '/v2/actor-runs/{run}/abort';
export const ACTOR_DATASET_ITEMS_PATH = '/v2/datasets/{dataset}/items';
/**
 * invariant(provider-limit): the vendor posts a run's event charge some seconds after the run ends (measured
 * 2026-12-30: between 3 and 10), so the run is read once more after this long before the money is booked.
 */
export const ACTOR_CHARGE_SETTLE_MS = 12_000;
/** invariant(provider-limit): the id of a run and of a dataset as the vendor issues them. */
export const ACTOR_RUN_ID_PATTERN = /^[A-Za-z0-9]{10,32}$/u;
/** invariant(provider-limit): run states. */
export const ACTOR_STATES_RUNNING: ReadonlySet<string> = new Set(['READY', 'RUNNING']);
export const ACTOR_STATE_SUCCEEDED = 'SUCCEEDED';
export const ACTOR_STATES_ABORTING: ReadonlySet<string> = new Set(['ABORTING', 'TIMING-OUT']);
/** invariant(provider-limit): payment-required and rate-limit statuses of the vendor. */
export const ACTOR_STATUS_OUT_OF_CREDIT: ReadonlySet<number> = new Set([402]);
export const ACTOR_STATUS_RATE_LIMITED = 429;
export const ACTOR_STATUS_REJECTED: ReadonlySet<number> = new Set([401, 403]);
// invariant(security): the largest start, poll or abort body read, in bytes: a hostile reply cannot fill memory.
export const ACTOR_CONTROL_BODY_MAX_BYTES = 256 * 1024;
// invariant(security): the most of an error answer read, only to find the kind of refusal in it.
export const ACTOR_REFUSAL_BODY_MAX_BYTES = 4 * 1024;
// invariant(security): the largest dataset body read, in bytes: a hostile or runaway reply cannot fill memory.
export const ACTOR_DATASET_BODY_MAX_BYTES = 4 * 1024 * 1024;
/** invariant(wire): USD to micro-USD. */
export const MICRO_USD_PER_USD = 1_000_000;

/** Redis keys of the money counters (a UTC day and a job). */
export const VENDOR_SPEND_KEY_PREFIX = 'research:vendor-spend:v1:';
// invariant(math): a job's counter must outlive the longest job and its settling; seven days is a week of margin, not a choice.
export const VENDOR_SPEND_JOB_TTL_SECONDS = 7 * 24 * 3600;
// invariant(math): a day's counter covers its UTC day plus two days of margin so a late settle still lands on it.
export const VENDOR_SPEND_DAY_TTL_SECONDS = 3 * 24 * 3600;

/** The sentences a skipped step carries. Fixed text: nothing of a vendor reply. */
export const VENDOR_SKIP_WARNING = 'A paid read of a public platform was skipped:';

/** invariant(wire): how an actor provider names itself in the fixed sentences it throws. */
export const ACTOR_PROVIDER_NAME = 'Actor provider';

/** invariant(wire): the snippet of a social result (the longer excerpt rides in `pageText`) and the cut of a title made from the text. */
export const SOCIAL_SNIPPET_MAX_CHARS = 600;
export const SOCIAL_TITLE_FALLBACK_CHARS = 90;
