import { HighlightErrorCode } from '@claw/shared-types';

/** Probes one replica runs at once; past it the request is refused, never queued. */
export const HIGHLIGHT_PROBE_MAX_CONCURRENT = 3;
/** `POST /highlights/sources/probe`: per client and minute. */
export const HIGHLIGHT_PROBE_THROTTLE = { default: { limit: 6, ttl: 60_000 } };
/**
 * Probes one user may start in a UTC day (design 02-ingest): an abuse counter, so a probe the source
 * refuses counts too. It is not money and not a plan limit.
 */
export const HIGHLIGHT_PROBE_COUNTER_KEY_PREFIX = 'claw:highlight:probes:';
/** Two days: past the day the key counts, then Redis drops it. */
export const HIGHLIGHT_PROBE_COUNTER_TTL_SECONDS = 172_800;

export const HIGHLIGHT_PROBE_TITLE_MAX_CHARS = 200;
/** The longest raw title read before it is cut; a longer one is refused by the schema. */
export const HIGHLIGHT_PROBE_RAW_TITLE_MAX_CHARS = 20_000;
/** Control, format and line-separator characters: none belongs in a title. */
export const HIGHLIGHT_TITLE_UNSAFE_PATTERN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;
export const HIGHLIGHT_TITLE_SPACES_PATTERN = /\s{2,}/gu;

export const HIGHLIGHT_PROBE_TOKEN_VERSION = 'h1';
/** Separates this key from every other use of the secret it is derived from. */
export const HIGHLIGHT_PROBE_TOKEN_KEY_LABEL = 'claw:highlight:probe-token:v1';
/** The longest token jobs accepts. */
export const HIGHLIGHT_PROBE_TOKEN_LIMIT_CHARS = 8192;

/** yt-dlp live states that mean the video is not finished yet. */
export const HIGHLIGHT_LIVE_STATUS_ERRORS: Readonly<Record<string, HighlightErrorCode>> = {
  is_live: HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE,
  is_upcoming: HighlightErrorCode.HIGHLIGHT_SOURCE_UPCOMING,
  post_live: HighlightErrorCode.HIGHLIGHT_SOURCE_STILL_PROCESSING,
};
export const HIGHLIGHT_FINISHED_LIVE_STATUSES: ReadonlySet<string> = new Set([
  'not_live',
  'was_live',
]);

/**
 * Extractors that read a RECORDED video although their name says "live" (17LIVE's clips and VODs).
 * Every other live-named extractor with no finished state is still refused.
 */
export const HIGHLIGHT_RECORDED_LIVE_NAMED_EXTRACTORS: ReadonlySet<string> = new Set([
  'IchinanaLiveClip',
  'IchinanaLiveVOD',
]);
/** File endings that are sound only, when the site names no video codec and no frame size. */
export const HIGHLIGHT_AUDIO_ONLY_EXTENSIONS: ReadonlySet<string> = new Set([
  'mp3',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'flac',
  'wav',
  'weba',
  'mpga',
  'wma',
]);

/**
 * What a failed yt-dlp line means; the FIRST match wins, so the specific phrases come first. Every
 * pattern is linear. Text that matches none is FAILED: a cause is never guessed.
 */
export const HIGHLIGHT_YTDLP_ERROR_RULES: ReadonlyArray<readonly [RegExp, HighlightErrorCode]> = [
  // A page handed over to a YouTube reader the run was not given: the download switch (ADR-272).
  [
    /no suitable extractor \(youtube[a-z]{0,40}\)/iu,
    HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED,
  ],
  [
    /no suitable extractor found for url https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\//iu,
    HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED,
  ],
  [
    /private video|this video is private|members?[- ]only|subscriber[- ]only|registered users|login required|when logged.?in|account credentials|confirm your age|requires? (?:a )?(?:login|subscription|payment)/iu,
    HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
  ],
  // The last phrase is TikTok's: "Your IP address is blocked from accessing this post".
  [
    /not a bot|page needs to be reloaded|ip address is blocked/iu,
    HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
  ],
  [
    /geo.?restrict|not available (?:from|in) your (?:location|country)|blocked (?:it )?in your country/iu,
    HighlightErrorCode.HIGHLIGHT_SOURCE_GEO_BLOCKED,
  ],
  [
    /http error 429|too many requests|rate.?limit/iu,
    HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
  ],
  [/\bDRM\b/u, HighlightErrorCode.HIGHLIGHT_SOURCE_ENCRYPTED],
  [/premieres in|will begin in|is upcoming/iu, HighlightErrorCode.HIGHLIGHT_SOURCE_UPCOMING],
  [/still (?:being )?process/iu, HighlightErrorCode.HIGHLIGHT_SOURCE_STILL_PROCESSING],
  [/\bfragments?\b.*(?:not found|unavailable)/iu, HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE],
  [/unsupported url|no suitable extractor/iu, HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
  [/http error 403|forbidden/iu, HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED],
  [
    /http error 404|http error 410|video unavailable|does not exist|has been (?:removed|deleted)|no longer available/iu,
    HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
  ],
  [/timed? ?out/iu, HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT],
  [/log ?in|sign ?in/iu, HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED],
  [
    /requested format is not available|no video formats/iu,
    HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
  ],
];

/**
 * Failures worth another attempt: a block, a limit or a glitch that can pass. Everything else is a
 * fact about the source and fails the unit at once.
 */
export const HIGHLIGHT_TRANSIENT_MEDIA_ERRORS: ReadonlySet<HighlightErrorCode> = new Set([
  HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
  HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
  HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
  HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
  HighlightErrorCode.HIGHLIGHT_CAPACITY,
  /** The scanner of a link download gave no verdict (G3): tried again, then refused; never a pass. */
  HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
]);
