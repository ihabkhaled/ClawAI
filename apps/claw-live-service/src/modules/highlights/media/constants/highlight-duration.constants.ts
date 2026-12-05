// Sites whose pages give no length. It is measured before anything is priced (ADR-273): from the
// segments of the finished HLS playlist yt-dlp names, or, for Instagram, from the figure its own
// media links carry. The downloaded file is then held to that figure before anything is charged.

/** Only these are measured; every other site without a length stays refused. Exact hosts. */
export const HIGHLIGHT_MEASURED_DURATION_HOSTS: ReadonlySet<string> = new Set([
  'bsky.app',
  'picarto.tv',
  'www.picarto.tv',
  'lrt.lt',
  'www.lrt.lt',
  'dropbox.com',
  'www.dropbox.com',
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
]);
/** The key of the probe line that carries every format's link (yt-dlp's traversal syntax). */
export const HIGHLIGHT_FORMAT_LINKS_FIELD = 'formats.:.url';
export const HIGHLIGHT_FORMAT_LINKS_MAX = 64;

export const HIGHLIGHT_PLAYLIST_SUFFIX = '.m3u8';
export const HIGHLIGHT_PLAYLIST_HEADER = '#EXTM3U';
export const HIGHLIGHT_PLAYLIST_END_TAG = '#EXT-X-ENDLIST';
export const HIGHLIGHT_PLAYLIST_VARIANT_TAG = '#EXT-X-STREAM-INF';
export const HIGHLIGHT_PLAYLIST_SEGMENT_TAG = '#EXTINF:';
/** The seconds of one segment line; one bounded repeat, so matching is linear. */
export const HIGHLIGHT_PLAYLIST_SEGMENT_PATTERN = /^#EXTINF:([\d.]{1,32}),/u;
/** No segment of a recorded video is longer; a bigger figure makes the length unknown. */
export const HIGHLIGHT_PLAYLIST_MAX_SEGMENT_SECONDS = 3600;
export const HIGHLIGHT_PLAYLIST_MAX_BYTES = 8 * 1024 * 1024;
/** Renditions tried before giving up. */
export const HIGHLIGHT_PLAYLIST_MAX_TRIED = 2;
export const HIGHLIGHT_PLAYLIST_MAX_REDIRECTS = 2;
export const HIGHLIGHT_PLAYLIST_REDIRECT_STATUSES: ReadonlySet<number> = new Set([
  301, 302, 303, 307, 308,
]);
export const HIGHLIGHT_PLAYLIST_TIMEOUT_MS = 10_000;
export const HIGHLIGHT_PLAYLIST_USER_AGENT = 'ClawAI-LinkCheck/1.0';

export const HIGHLIGHT_INSTAGRAM_HOST_SUFFIX = 'instagram.com';
/** Instagram's media links carry a base64 JSON in `efg`, with `duration_s`. */
export const HIGHLIGHT_INSTAGRAM_HINT_PARAM = 'efg';
export const HIGHLIGHT_INSTAGRAM_HINT_MAX_CHARS = 4096;
