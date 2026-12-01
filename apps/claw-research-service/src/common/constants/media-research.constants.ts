/** Captions are read only from this research depth up (engine runs). */
export const CAPTION_MIN_DEPTH = 2;
/** Caption files fetched per run; each is one `WEB_FETCH` unit. */
export const CAPTION_MAX_TRACKS_PER_RUN = 2;
/** Wall-clock cap for the caption phase. */
export const CAPTION_PHASE_DEADLINE_MS = 10_000;
export const CAPTION_FETCH_TIMEOUT_MS = 8_000;
/** `<track>` tags read per page. */
export const CAPTION_MAX_TRACK_TAGS = 40;
export const CAPTION_TRACK_OPENER_RE = /<(track)\b/giu;
export const CAPTION_KINDS: readonly string[] = ['captions', 'subtitles'];
export const CAPTION_FILE_PATTERN = /\.(?:vtt|srt)$/u;
/**
 * Never even asked for. YouTube's robots.txt disallows `/api/` (its caption
 * endpoint); these hosts are refused here as well as by robots.txt.
 */
export const CAPTION_REFUSED_HOSTS: readonly string[] = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'googlevideo.com',
  'ytimg.com',
];
export const CAPTION_REFUSED_PATH_PART = '/api/timedtext';

export const TRANSCRIPT_MAX_INPUT_CHARS = 200_000;
export const TRANSCRIPT_MAX_CUES = 3_000;
/** A segment is closed at a sentence end or at this length. */
export const TRANSCRIPT_SEGMENT_MAX_CHARS = 220;
export const TRANSCRIPT_SENTENCE_END_PATTERN = /[.!?\u061F\u06D4\u0964\u3002\uFF01\uFF1F]$/u;
/** One part of a cue time: `00`, `01`, `02.500` or `02,500`. */
export const TRANSCRIPT_TIME_PART_PATTERN = /^\d{1,3}$/u;
export const TRANSCRIPT_TIMING_ARROW = '-->';
/** The time marker a transcript line carries in an item's snippet: `[1:02]`, `[1:02:03]`. */
export const TRANSCRIPT_MARKER_PATTERN = /^\[[\d:]{4,9}\]\s*/u;
export const TRANSCRIPT_MIN_SEGMENTS = 1;
/** Page text kept above the transcript, and transcript characters added. */
export const CAPTION_PAGE_TEXT_MAX_CHARS = 5_000;
export const CAPTION_TRANSCRIPT_MAX_CHARS = 7_000;
export const CAPTION_SNIPPET_HEADING = 'Captions of the video on this page (time in brackets):';

/** The cross-site frontier runs from this depth in engine runs ... */
export const FRONTIER_MIN_DEPTH = 3;
/** ... and reads this share of the depth's page budget, so it never adds pages. */
export const FRONTIER_BUDGET_SHARE = 0.25;
/**
 * The frontier and the captions live INSIDE the one 30 s page phase: callers
 * (chat-service) wait for search + that phase and drop a run that takes longer.
 * With a frontier, the first wave leaves it this much of the phase.
 */
export const FRONTIER_RESERVED_MS = 8_000;
/** Less time than this left: no further page wave or caption file is started. */
export const PAGE_PHASE_MIN_BUDGET_MS = 2_000;
/** Links read per page. */
export const FRONTIER_MAX_LINKS_PER_PAGE = 100;
/** Evidence confidence of a page reached by a link. */
export const FRONTIER_LINK_CONFIDENCE = 0.55;
/** Topic words a link's address must share with the question. */
export const FRONTIER_MIN_TOPIC_MATCHES = 1;
/** Added to a search hit still unread, so links must be clearly on topic to beat it. */
export const FRONTIER_HIT_BASE_PRIORITY = 2;
/** Paths that DO something on GET (sign out, unsubscribe) or are site chrome. */
export const FRONTIER_REFUSED_PATH_PATTERN =
  /(?:^|[/_-])(?:log-?in|log-?out|sign-?in|sign-?out|sign-?up|register|unsubscribe|subscribe|cart|checkout|account|delete|remove|confirm|verify|reset|password|share|print|privacy|terms|cookie|cookies|advert|ads)(?:[/_.-]|$)/u;
export const FRONTIER_REFUSED_QUERY_PATTERN =
  /(?:^|&)(?:token|session|sid|auth|key|apikey|api_key|sig|signature|email|code|password|otp)=/iu;
export const FRONTIER_REFUSED_EXTENSION_PATTERN =
  /\.(?:jpe?g|png|gif|webp|svg|ico|css|js|zip|gz|rar|7z|exe|msi|dmg|apk|mp3|mp4|m4a|wav|avi|mov|webm|woff2?|ttf)$/u;

/** Name endings that only mean something inside a network. */
export const DISCOVERED_HOST_REFUSED_SUFFIXES: readonly string[] = [
  '.local',
  '.localhost',
  '.internal',
  '.lan',
  '.home.arpa',
  '.test',
  '.invalid',
];
