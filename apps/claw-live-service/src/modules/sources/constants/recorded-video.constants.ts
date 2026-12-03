// Recorded videos (ADR-221 batch 6, owner decision 2026-11-24): a reel, post or past stream is
// downloaded once by yt-dlp into the run's temp dir, then played along at normal speed.

/** Policy default (`recordedVideoMaxSeconds`): 3 hours. */
export const RECORDED_VIDEO_DEFAULT_MAX_SECONDS = 10_800;
/** No policy version may allow more than 12 hours. */
export const RECORDED_VIDEO_MAX_SECONDS_CEILING = 43_200;

/**
 * The resolve-time check: is this link a recorded video yt-dlp can read, and how long is it?
 * Same safety flags as the live probe (no config, no generic extractor, the canonical URL we
 * built); prints `<is_live> <duration> <id>` and downloads nothing.
 */
export const YTDLP_RECORDED_PROBE_ARGS: readonly string[] = [
  '--no-config',
  '--js-runtimes',
  'node',
  '--use-extractors',
  'default,-generic',
  '--no-playlist',
  '--no-warnings',
  '--quiet',
  '--socket-timeout',
  '10',
  '--cache-dir',
  '/tmp/yt-dlp-cache',
  '--skip-download',
  '--print',
  '%(is_live)s %(duration)s %(id)s %(extractor_key)s %(width)s %(height)s',
];
/**
 * A live extractor that reports no length is a live room the server cannot pull (Huya serves FLV,
 * 2026-11-25), never a recorded video.
 */
export const YTDLP_LIVE_EXTRACTOR_PATTERN = /live/iu;

/**
 * The worker's download: smallest video that still gives a readable frame plus the audio (vision
 * modes), or the audio alone (AUDIO). Bounded by size; the file lands in the run's temp dir.
 */
export const YTDLP_RECORDED_VISION_FORMAT = 'b[height<=480]/b/ba';
export const YTDLP_RECORDED_AUDIO_FORMAT = 'ba/b[height<=480]/b';
/**
 * No selector above has a `+`, and no `--merge-output-format` is given: yt-dlp never joins two streams with its own
 * ffmpeg BEFORE the safety scan (this runs in the container that holds the platform's secrets). A site that only
 * offers separate streams gives audio only.
 */
/**
 * The most a recording may be: what file-service's STREAM scan takes (`FILE_SCAN_STREAM_MAX_BYTES`, 1,600,000,000,
 * ADR-262 addendum). yt-dlp skips a larger one instead of downloading it to be refused. 1500M is 1,572,864,000 bytes,
 * under that cap; tools/__tests__/upload-scan-cap-agree.test.mjs keeps the two in step (it was 14M, under the 15 MB of the
 * base64 route, until the stream route existed).
 */
export const YTDLP_RECORDED_MAX_FILESIZE = '1500M';
/** What yt-dlp says when it skipped the file for `--max-filesize` (it exits 0 with no file). */
export const YTDLP_RECORDED_TOO_LARGE_MARK = 'larger than max-filesize';
export const YTDLP_RECORDED_DOWNLOAD_ARGS: readonly string[] = [
  '--no-config',
  '--js-runtimes',
  'node',
  '--use-extractors',
  'default,-generic',
  '--no-playlist',
  '--no-warnings',
  '--quiet',
  '--no-progress',
  '--no-part',
  '--socket-timeout',
  '15',
  '--cache-dir',
  '/tmp/yt-dlp-cache',
  '--max-filesize',
  YTDLP_RECORDED_MAX_FILESIZE,
  '--print',
  'after_move:filepath',
];
/** A 3-hour video at 480p downloads in a few minutes; past this the run fails honestly. */
export const YTDLP_RECORDED_DOWNLOAD_TIMEOUT_MS = 15 * 60_000;
export const YTDLP_RECORDED_OUTPUT_TEMPLATE = 'media.%(ext)s';
/** yt-dlp prints `NA` for a field the site does not report. */
export const YTDLP_MISSING_FIELD = 'NA';

/** At most this much new audio is cut per poll, so one poll never blocks the lease renewal. */
export const RECORDED_MAX_CHUNKS_PER_POLL = 3;
/** ffmpeg seeks into the local file and decodes one chunk, bounded like every other decode. */
export const RECORDED_FRAME_FILE = 'frame.jpg';
