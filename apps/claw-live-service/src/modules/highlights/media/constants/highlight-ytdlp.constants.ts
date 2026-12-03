// The yt-dlp profile of Highlight Studio. It keeps Live's safety flags (no user config, Node as the
// JS runtime, no generic extractor, one video, the canonical URL we built, argv only) and adds what a
// long download needs. `--proxy` (the egress guard) is put in front of these by the caller.

/** Both the probe and the download. No cookies, netrc, plugins or remote code, ever. */
export const HIGHLIGHT_YTDLP_SAFETY_ARGS: readonly string[] = [
  '--no-config',
  '--no-plugin-dirs',
  '--no-remote-components',
  '--no-cookies',
  '--no-cookies-from-browser',
  '--no-cache-dir',
  '--js-runtimes',
  'node',
  '--use-extractors',
  'default,-generic',
  '--no-playlist',
  '--socket-timeout',
  '15',
];

/**
 * Only protocols yt-dlp's own downloaders read: plain HTTP(S), HLS and DASH segments. RTMP, RTSP,
 * MMS and the like would be handed to a tool the egress guard cannot steer.
 */
export const HIGHLIGHT_YTDLP_FORMAT =
  "bv*[protocol~='^(https?|m3u8|m3u8_native|http_dash_segments)$']" +
  "+ba[protocol~='^(https?|m3u8|m3u8_native|http_dash_segments)$']" +
  "/b[protocol~='^(https?|m3u8|m3u8_native|http_dash_segments)$']";
/** `res` is the smaller side, so a portrait video is judged the same way. */
export const HIGHLIGHT_YTDLP_SORT_SUFFIX = ',vcodec:h264,acodec:aac';

export const HIGHLIGHT_YTDLP_PROBE_ARGS: readonly string[] = [
  '--skip-download',
  // A channel or playlist link prints flat entries (no length) instead of walking every video.
  '--flat-playlist',
  '--no-warnings',
  '--quiet',
  '--print',
  '%(.{id,title,duration,live_status,is_live,extractor_key,width,height,vcodec,filesize,filesize_approx,tbr,_type})j',
];

/**
 * yt-dlp writes the size it expects here before downloading. The watchdog compares the folder with
 * it: that is the progress. yt-dlp prints progress lines on STDOUT (verified 2026-11-29), which the
 * process wrapper buffers and caps, so a long download must print none.
 */
export const HIGHLIGHT_YTDLP_EXPECTED_SIZE_FILE = 'expected-bytes.txt';
export const HIGHLIGHT_YTDLP_EXPECTED_SIZE_TEMPLATE = 'before_dl:%(filesize,filesize_approx)s';
/** The longest size text read back. */
export const HIGHLIGHT_YTDLP_EXPECTED_SIZE_MAX_CHARS = 32;

/**
 * yt-dlp's own ffmpeg steps read the downloaded files only, and no playlist or concat file dressed
 * up as media. The key MUST be `<PostProcessor>+ffmpeg_i`: yt-dlp silently ignores `ffmpeg_i` here
 * and puts `<PostProcessor>+ffmpeg` after the inputs (checked on its real command lines,
 * 2026-11-29), so one entry per step that can run.
 */
export const HIGHLIGHT_YTDLP_FFMPEG_STEPS: readonly string[] = [
  'Merger',
  'FixupM3u8',
  'FixupM4a',
  'FixupStretched',
  'FixupTimestamp',
  'FixupDuration',
];
export const HIGHLIGHT_YTDLP_POSTPROCESSOR_INPUT =
  '-protocol_whitelist file -format_whitelist mov,matroska,webm,mpegts,flv,aac,mp3,ogg,wav';
const HIGHLIGHT_YTDLP_POSTPROCESSOR_ARGS: readonly string[] = HIGHLIGHT_YTDLP_FFMPEG_STEPS.flatMap(
  (step) => ['--postprocessor-args', `${step}+ffmpeg_i:${HIGHLIGHT_YTDLP_POSTPROCESSOR_INPUT}`],
);

export const HIGHLIGHT_YTDLP_DOWNLOAD_ARGS: readonly string[] = [
  '--no-warnings',
  '--quiet',
  '--no-progress',
  // A missing fragment is a silent hole in the video: fail instead (yt-dlp skips them by default).
  '--abort-on-unavailable-fragments',
  '--retries',
  '10',
  '--fragment-retries',
  '10',
  '--concurrent-fragments',
  '4',
  '--no-mtime',
  '--merge-output-format',
  'mkv',
  // yt-dlp's own HLS and DASH readers, never its ffmpeg downloader.
  '--downloader',
  'm3u8:native',
  '--downloader',
  'dash:native',
  // If yt-dlp falls back to ffmpeg as a downloader anyway, ffmpeg may open no network protocol:
  // the download fails closed (proven in the container, 2026-11-29).
  '--downloader-args',
  'ffmpeg_i:-protocol_whitelist file,crypto,data',
  ...HIGHLIGHT_YTDLP_POSTPROCESSOR_ARGS,
  '--print',
  'after_move:filepath',
];

export const HIGHLIGHT_YTDLP_OUTPUT_TEMPLATE = 'media.%(ext)s';
export const HIGHLIGHT_YTDLP_MAX_OUTPUT_BYTES = 64 * 1024;
export const HIGHLIGHT_PROBE_TIMEOUT_MS = 45_000;
/** The tallest format the probe sizes (the download uses the policy limit). */
export const HIGHLIGHT_PROBE_MAX_HEIGHT = 1080;
/** Pages, player scripts and manifests of one probe. */
export const HIGHLIGHT_PROBE_MAX_WIRE_BYTES = 64n * 1024n * 1024n;

/** The hard limit of one download, whatever the request asks for. */
export const HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS = 60 * 60_000;
export const HIGHLIGHT_DOWNLOAD_WATCH_MS = 5000;
/** No new byte on disk or on the wire for this long stops the download. */
export const HIGHLIGHT_DOWNLOAD_STALL_MS = 180_000;
/** The free space kept when the policy cannot be read. */
export const HIGHLIGHT_DOWNLOAD_FALLBACK_FREE_BYTES = 2n * 1024n * 1024n * 1024n;
/** A merge holds its inputs and its output: the folder may reach twice the cap, plus this. */
export const HIGHLIGHT_DOWNLOAD_DIRECTORY_SLACK_BYTES = 64 * 1024 * 1024;
/** Bytes on the wire beyond the cap (pages, manifests, protocol overhead): 10% plus this. */
export const HIGHLIGHT_DOWNLOAD_WIRE_SLACK_BYTES = 64n * 1024n * 1024n;

export const HIGHLIGHT_DOWNLOAD_DIRECTORY_NAME = 'download';
export const HIGHLIGHT_SOURCE_FILE_STEM = 'source';
/** Where an uploaded file is copied and hash-checked before anything probes it; renamed to `source.<ext>` after. */
export const HIGHLIGHT_UPLOAD_STAGING_NAME = 'upload-copy';
export const HIGHLIGHT_SOURCE_EXTENSIONS: ReadonlySet<string> = new Set([
  'mkv',
  'mp4',
  'webm',
  'mov',
  'm4v',
  'ts',
  'flv',
]);
/** The progress shown never reaches 1 before the file is verified. */
export const HIGHLIGHT_DOWNLOAD_PROGRESS_CEILING = 0.95;

/** How many error lines of a run are kept for classification. Never logged: they echo the link. */
export const HIGHLIGHT_YTDLP_ERROR_LINES = 12;
export const HIGHLIGHT_YTDLP_ERROR_LINE_PREFIX = 'ERROR:';
/** yt-dlp skips these without an error line and exits 0 with no file. */
export const HIGHLIGHT_YTDLP_TOO_LARGE_MARK = 'larger than max-filesize';
export const HIGHLIGHT_YTDLP_FILTERED_MARK = 'does not pass filter';
