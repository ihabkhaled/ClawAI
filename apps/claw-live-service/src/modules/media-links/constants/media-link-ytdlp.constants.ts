// yt-dlp and ffmpeg of chat link analysis. The safety flags are Highlight Studio's
// (HIGHLIGHT_YTDLP_SAFETY_ARGS) and the download profile is Live's recorded one
// (YTDLP_RECORDED_DOWNLOAD_ARGS); only what chat needs on top is here. No cookies, accounts, proxies
// of anyone's, PO tokens or extra request rate (ADR-271): `--proxy` is our own egress guard.

import { MEDIA_LINK_MAX_FILE_BYTES } from './media-link.constants';

/** Metadata only. `--ignore-no-formats-error` lets an image or text post still print its text. */
export const MEDIA_LINK_PROBE_ARGS: readonly string[] = [
  '--skip-download',
  '--flat-playlist',
  '--ignore-no-formats-error',
  '--quiet',
  '--dump-single-json',
];
export const MEDIA_LINK_PROBE_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

const FFMPEG_DOWNLOADER_GUARD: readonly string[] = [
  '--downloader',
  'm3u8:native',
  '--downloader-args',
  'ffmpeg_i:-protocol_whitelist file,crypto,data',
];

/** Captions from the metadata already read (`--load-info-json`): the page is not asked again. */
export const MEDIA_LINK_CAPTION_ARGS: readonly string[] = [
  '--skip-download',
  '--ignore-no-formats-error',
  '--quiet',
  '--no-warnings',
  '--sub-format',
  'vtt/srt',
  ...FFMPEG_DOWNLOADER_GUARD,
  '--output',
  'captions',
];
/** A language code as platforms key their tracks; anything else (`live_chat`, a flag) is never asked. */
// eslint-disable-next-line security/detect-unsafe-regex -- bounded repeats, each part starts with `-`
export const MEDIA_LINK_CAPTION_KEY_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,12}){0,3}$/u;
export const MEDIA_LINK_CAPTION_FILE_PATTERN = /^captions\..{1,60}\.(?:vtt|srt)$/u;
/** A finished track in a format this service cannot read (never a `.part` file). */
export const MEDIA_LINK_OTHER_CAPTION_FILE_PATTERN =
  /^captions\..{1,60}\.(?:ttml|json|json3|srv1|srv2|srv3|ass|xml|lrc|sbv|dfxp)$/u;
export const MEDIA_LINK_ORIGINAL_SUFFIX = '-orig';
/** With no stated language, an automatic track is used only when it cannot be a translation list. */
export const MEDIA_LINK_MAX_UNKNOWN_AUTO_TRACKS = 3;

const PROTOCOL = "[protocol~='^(https?|m3u8|m3u8_native|http_dash_segments)$']";
const SIZE = `[filesize<?${String(MEDIA_LINK_MAX_FILE_BYTES)}][filesize_approx<?${String(MEDIA_LINK_MAX_FILE_BYTES)}]`;
const FIT = `${SIZE}${PROTOCOL}`;
/**
 * At most 480p, under file-service's size, over protocols yt-dlp reads itself. One file with both when
 * the site has it; else video and audio as TWO files (the `,`), joined here AFTER both are scanned
 * (yt-dlp's own merge would run before the scan).
 */
export const MEDIA_LINK_FORMAT = `b[height<=480]${FIT}/((bv[height<=480][ext=mp4]${FIT}/bv[height<=480]${FIT}/wv${FIT}),(ba[ext=m4a]${FIT}/ba${FIT}))/w${PROTOCOL}`;

export const MEDIA_LINK_DOWNLOAD_ARGS: readonly string[] = [
  ...FFMPEG_DOWNLOADER_GUARD,
  '--downloader',
  'dash:native',
  '--abort-on-unavailable-fragments',
  '--fixup',
  'never',
  '--max-filesize',
  String(MEDIA_LINK_MAX_FILE_BYTES),
  '--format',
  MEDIA_LINK_FORMAT,
  '--output',
  'media.%(format_id)s.%(ext)s',
];
export const MEDIA_LINK_MAX_FILES = 2;
export const MEDIA_LINK_TOOL_MAX_OUTPUT_BYTES = 64 * 1024;

export const MEDIA_LINK_ERROR_LINE_PATTERN = /^(?:ERROR|WARNING):/u;
export const MEDIA_LINK_ERROR_LINES = 20;
/** Said by every image or text post: not a failure on a platform that has such posts. */
export const MEDIA_LINK_NO_VIDEO_PATTERN =
  /no video formats|requested format is not available|no video could be found|no video in this post/iu;
export const MEDIA_LINK_NOT_PUBLIC_PATTERN =
  /private video|this video is private|private account|account is private|post is private|members?[- ]only|subscriber[- ]only|confirm your age|age[- ]restricted|requires? (?:a )?(?:subscription|payment)|registered users/iu;
export const MEDIA_LINK_SIGN_IN_WALL_PATTERN =
  /account authentication is required|only works when logged.?in|use --cookies|--cookies-from-browser/iu;

export const MEDIA_LINK_FFMPEG = 'ffmpeg';

export const MEDIA_LINK_MIME_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['mp4', 'video/mp4'],
  ['m4v', 'video/mp4'],
  ['webm', 'video/webm'],
  ['mov', 'video/quicktime'],
  ['mkv', 'video/x-matroska'],
  ['3gp', 'video/3gpp'],
  ['mp3', 'audio/mpeg'],
  ['m4a', 'audio/mp4'],
  ['ogg', 'audio/ogg'],
  ['opus', 'audio/ogg'],
  ['wav', 'audio/wav'],
  ['flac', 'audio/flac'],
  ['aac', 'audio/aac'],
]);
export const MEDIA_LINK_AUDIO_EXTENSIONS: ReadonlySet<string> = new Set([
  'mp3',
  'm4a',
  'ogg',
  'opus',
  'wav',
  'flac',
  'aac',
]);

export const MEDIA_LINK_UPLOAD_PATH = '/api/v1/internal/files/upload-internal';
export const MEDIA_LINK_TOO_LARGE_STORE_CODE = 'FILE_TOO_LARGE';

/** The internal files route: `DELETE <path>/<id>?userId=` removes a file of that user. */
export const MEDIA_LINK_FILES_PATH = '/api/v1/internal/files';
