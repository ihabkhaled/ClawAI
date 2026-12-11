/** Published captions of one video or episode (ADR-288). */

/** Also the sign for the scanner that the body is plain text (`scanNameFor`). */
export const PLATFORM_CONTENT_ACCEPT_CAPTIONS = 'text/vtt, text/plain;q=0.9, */*;q=0.1';

export const PLATFORM_TRANSCRIPT_UNREAD_WARNING = 'the transcript could not be read';
export const PLATFORM_TRANSCRIPT_CUT_WARNING =
  'the transcript is cut: only its first part is included';
export const PLATFORM_TRANSCRIPT_AUTOMATIC_WARNING =
  'the transcript is automatic captions and may contain mistakes';
export const PLATFORM_TRANSCRIPT_LANGUAGE_WARNING_PREFIX = 'transcript language: ';
/** A language code a warning may repeat; anything else a platform sends is left out. */
export const PLATFORM_TRANSCRIPT_LANGUAGE_PATTERN = /^[a-z][a-z0-9-]{1,19}$/iu;

/** Named entities caption files carry. */
export const PLATFORM_TRANSCRIPT_ENTITY_PATTERN = /&(?:amp|lt|gt|quot|apos|nbsp|#39|#x27);/gu;

/*
 * Caption hosts. Exact names only: each one is also on `PLATFORM_API_FIXED_HOSTS`, and a caption address on any
 * other host is refused before anything is sent.
 */
export const VIMEO_PLAYER_ORIGIN = 'https://player.vimeo.com';
export const VIMEO_PLAYER_HOST = 'player.vimeo.com';
export const VIMEO_CAPTION_HOST = 'captions.vimeo.com';
export const DAILYMOTION_API_HOST = 'api.dailymotion.com';
/** `static2` is what the live probe saw (2026-12-11); `static1` is its sibling. */
export const DAILYMOTION_CAPTION_HOSTS: readonly string[] = [
  'static1.dmcdn.net',
  'static2.dmcdn.net',
];
export const DAILYMOTION_AUTO_SUFFIX = '-auto';
export const RUTUBE_CAPTION_HOST = 'pic.rtbcdn.ru';
export const BLUESKY_VIDEO_HOST = 'video.bsky.app';
export const SUBSTACK_CAPTION_HOST = 'substackcdn.com';

/** HLS playlist lines read, of the master playlist and of the subtitle playlist. */
export const BLUESKY_PLAYLIST_MAX_LINES = 500;
export const HLS_SUBTITLE_TAG = '#EXT-X-MEDIA:';
export const HLS_SUBTITLE_TYPE = 'TYPE=SUBTITLES';
export const HLS_URI_ATTRIBUTE = /URI="([^"]{1,500})"/u;
export const HLS_LANGUAGE_ATTRIBUTE = /LANGUAGE="([^"]{1,20})"/u;

export const ARCHIVE_CAPTION_FILE_PATTERN = /\.(?:vtt|srt)$/iu;
/** `name.en.srt` -> `en`. */
export const ARCHIVE_CAPTION_LANGUAGE_PATTERN = /\.([a-z]{2,3})\.(?:vtt|srt)$/iu;
/** archive.org marks its own speech recognition `name.asr.srt`. */
export const ARCHIVE_AUTOMATIC_CAPTION_PATTERN = /\.asr\.(?:vtt|srt)$/iu;
export const ARCHIVE_MAX_FILES_SCANNED = 2_000;
export const ARCHIVE_MAX_FILE_NAME_CHARS = 300;
export const ARCHIVE_SEVERAL_CAPTIONS_WARNING =
  'this item has several caption files; only one was read';
export const ARCHIVE_RECORDING_UNREAD_WARNING = 'the recording itself was not read';

export const COMMONS_TIMED_MEDIA_PATTERN = /^(?:audio\/|video\/|application\/ogg$)/u;
export const COMMONS_CAPTION_TYPE = 'text/vtt';

/** Substack's `audience` of a post anyone may read. A paid post's captions are never read. */
export const SUBSTACK_PUBLIC_AUDIENCE = 'everyone';
