/*
 * Speech to text for media the user linked (research engine B6, ADR-251). Every number here is a
 * hard ceiling of the PLATFORM's own cost: the user is never charged. What a plan may use is the
 * admin's `monthlyMediaMinutes` row (database); these bounds hold whatever that row says.
 */
import { SpeechRefusal } from '../enums/speech-refusal.enum';

/** Linked media files one research run transcribes. */
export const SPEECH_MAX_ITEMS_PER_RUN = 1;
/** Largest file downloaded, in bytes. */
export const SPEECH_MEDIA_MAX_BYTES = 20 * 1024 * 1024;
/** Longest recording transcribed, in seconds. */
export const SPEECH_ITEM_MAX_SECONDS = 600;
/** With less than this left of the monthly allowance nothing is started. */
export const SPEECH_ITEM_MIN_SECONDS = 30;
/** Most one recording may cost the platform ($0.15). file-service picks no model that could exceed it. */
export const SPEECH_ITEM_MAX_COST_MICRO_USD = 150_000;
/** With less than this left of the platform day nothing is started ($0.02). */
export const SPEECH_ITEM_MIN_COST_MICRO_USD = 20_000;
/** Most the platform spends on research speech to text in one UTC day, all users together ($1). */
export const SPEECH_PLATFORM_DAILY_BUDGET_MICRO_USD = 1_000_000;
/** A job still RUNNING after this long no longer holds minutes or money (the process died). */
export const SPEECH_HOLD_TTL_MS = 15 * 60 * 1000;
export const SPEECH_RETENTION_DAYS = 400;
/** The advisory lock every reservation takes, so two runs cannot take the same last cent. */
export const SPEECH_LOCK_KEY = 'research-media-speech';

export const SPEECH_DOWNLOAD_TIMEOUT_MS = 20_000;
/** How long research-service waits for file-service before it gives the call up for lost. */
export const SPEECH_TRANSCRIBE_TIMEOUT_MS = 150_000;
/** Kept free before the run's work deadline for storing and sending the answer. */
export const SPEECH_FINISH_MARGIN_MS = 3_000;
/** A crawl's caller waits five minutes, so its transcription may take longer than a search's. */
export const SPEECH_CRAWL_WAIT_MS = 150_000;

export const SPEECH_CACHE_PREFIX = 'research:media:v1:';
/** A delivered transcript answers the same user's next ask this long, without paying again. */
export const SPEECH_CACHE_TTL_SECONDS = 3_600;
/** A provider refusal is remembered this long: asking again would be billed again. */
export const SPEECH_REFUSAL_CACHE_TTL_SECONDS = 600;
export const SPEECH_REDIS_TIMEOUT_MS = 250;

export const SPEECH_FILE_SERVICE_PATH = '/api/v1/internal/files/transcribe-media';

/** The extensions file-service's transcription reads (mirrored: services share no code). */
export const SPEECH_MEDIA_EXTENSIONS: readonly string[] = [
  'mp3',
  'm4a',
  'wav',
  'ogg',
  'flac',
  'aac',
  'webm',
  'mp4',
  'mov',
  'mkv',
];

/** Content types accepted besides `audio/*` and `video/*`. */
export const SPEECH_EXTRA_CONTENT_TYPES: readonly string[] = [
  'application/ogg',
  'application/octet-stream',
  'binary/octet-stream',
];

/** The statuses that are the site saying no: never retried, never worked around. */
export const SPEECH_SITE_REFUSAL_STATUSES: readonly number[] = [401, 403, 429, 451, 503];

/**
 * Sites whose terms, robots rules or bot checks forbid downloading their media. Matched on label
 * boundaries, on every redirect hop, before anything is requested (plan section 6: never YouTube).
 */
export const SPEECH_REFUSED_HOSTS: readonly string[] = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'googlevideo.com',
  'ytimg.com',
  'googleusercontent.com',
  'vimeo.com',
  'vimeocdn.com',
  'tiktok.com',
  'tiktokcdn.com',
  'tiktokv.com',
  'instagram.com',
  'cdninstagram.com',
  'facebook.com',
  'fbcdn.net',
  'twitter.com',
  'x.com',
  'twimg.com',
  'twitch.tv',
  'ttvnw.net',
  'soundcloud.com',
  'sndcdn.com',
  'spotify.com',
  'scdn.co',
  'netflix.com',
  'dailymotion.com',
  'dmcdn.net',
  'reddit.com',
  'redd.it',
];

export const SPEECH_SNIPPET_HEADING =
  'Automatic transcript (speech to text) of the audio or video the user linked. Times in brackets are positions in the recording:';
/** Transcript characters one source carries (the evidence store keeps this much). */
export const SPEECH_SNIPPET_MAX_CHARS = 11_500;
/** One timed line of the transcript. */
export const SPEECH_SEGMENT_MAX_CHARS = 500;

/*
 * The bundle warnings. chat prints warnings OUTSIDE the untrusted fence, so they hold fixed text, a
 * checked host name and numbers only, never transcript text, a path or a provider's message.
 */
const ATTACH_HINT =
  'To have it read anyway, attach the file to the chat (an attached recording is transcribed with your own credit).';

export const SPEECH_REFUSAL_NOTES: Readonly<Record<SpeechRefusal, string>> = {
  [SpeechRefusal.SWITCHED_OFF]: `speech to text for linked media is switched off. ${ATTACH_HINT}`,
  [SpeechRefusal.NOT_IN_PLAN]: `your plan includes no research transcription of linked media. ${ATTACH_HINT}`,
  [SpeechRefusal.MONTH_USED]: `this month's research transcription minutes are used up. ${ATTACH_HINT}`,
  [SpeechRefusal.PLAN_UNREADABLE]: 'your plan could not be checked. Try again later.',
  [SpeechRefusal.PLATFORM_BUDGET]: `today's limit for research transcription is reached. ${ATTACH_HINT}`,
  [SpeechRefusal.MONEY_BUDGET]: `the research budget of this month is used up. ${ATTACH_HINT}`,
  [SpeechRefusal.UNAVAILABLE]: 'transcription is not available right now. Try again later.',
  [SpeechRefusal.FETCH_ALLOWANCE]: 'your plan allows no further page reads.',
  [SpeechRefusal.REFUSED_SITE]:
    "this site's rules do not allow downloading its audio or video, so it was not downloaded.",
  [SpeechRefusal.DOMAIN_POLICY]: 'this domain is not allowed here.',
  [SpeechRefusal.ROBOTS]:
    "the site's robots.txt does not allow this download (or could not be read).",
  [SpeechRefusal.UNSAFE_ADDRESS]: 'this address is not a public web address.',
  [SpeechRefusal.SITE_REFUSED]: 'the site refused the download. It was not retried another way.',
  [SpeechRefusal.NOT_MEDIA]: 'the address did not return an audio or video file.',
  [SpeechRefusal.TOO_LARGE]: `the file is larger than the 20 MB limit. ${ATTACH_HINT}`,
  [SpeechRefusal.TOO_LONG]: `the recording is longer than the minutes allowed for one research transcription (at most 10). ${ATTACH_HINT}`,
  [SpeechRefusal.UNREACHABLE]: 'the file could not be downloaded.',
  [SpeechRefusal.UNREADABLE]: 'the file could not be read as audio or video.',
  [SpeechRefusal.NO_SPEECH]: 'no speech was heard in it.',
  [SpeechRefusal.TRANSCRIPTION_FAILED]: 'the speech-to-text step failed. Try again later.',
  [SpeechRefusal.SAFETY_BLOCKED]: 'the linked media was blocked by the safety check.',
  [SpeechRefusal.SCANNER_UNAVAILABLE]:
    'the safety check is not available right now, so the file was not read. Try again later.',
};

/**
 * Refusals that are an outage, not a verdict on the file: never remembered, so the next ask goes to
 * file-service again instead of being served the outage for `SPEECH_REFUSAL_CACHE_TTL_SECONDS`.
 */
export const SPEECH_TRANSIENT_REFUSALS: ReadonlySet<SpeechRefusal> = new Set([
  SpeechRefusal.SCANNER_UNAVAILABLE,
]);

export const SPEECH_PENDING_NOTE =
  "did not finish within this research run's time limit. The transcript is not part of this answer; ask again in a minute to use it (it is kept for one hour).";
export const SPEECH_ONE_FILE_NOTE =
  'Research transcribes only one linked audio or video file per run; the other linked files were not read.';
