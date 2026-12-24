// Limits of chat link analysis (ADR-271). Constants, not policy or env: the only switch is the live
// policy's optional `chatMediaLinksEnabled`.

import { MediaLinkKind } from '../enums/media-link-kind.enum';
import type { MediaLinkCaptions } from '../types/media-link.types';

export const MEDIA_LINK_MAX_URLS = 3;
export const MEDIA_LINK_URL_MAX_CHARS = 2048;
export const MEDIA_LINK_USER_ID_PATTERN = /^[\w-]{1,64}$/u;
// eslint-disable-next-line security/detect-unsafe-regex -- one optional bounded part
export const MEDIA_LINK_LANGUAGE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/u;
export const MEDIA_LINK_MAX_LANGUAGES = 5;
export const MEDIA_LINK_MAX_REQUEST_SECONDS = 86_400;

/** Links one user may have described, and videos one user may have downloaded, in one UTC day. */
export const MEDIA_LINK_DESCRIBE_PER_DAY = 200;
export const MEDIA_LINK_FETCH_PER_DAY = 20;
export const MEDIA_LINK_DAILY_CAPS: Readonly<Record<MediaLinkKind, number>> = {
  [MediaLinkKind.DESCRIBE]: MEDIA_LINK_DESCRIBE_PER_DAY,
  [MediaLinkKind.FETCH]: MEDIA_LINK_FETCH_PER_DAY,
};
export const MEDIA_LINK_QUOTA_KEY_PREFIX = 'claw:live:media-link:';
export const MEDIA_LINK_QUOTA_TTL_SECONDS = 2 * 24 * 60 * 60;
/** What one user's link downloads may add to storage in one UTC day, pictures included. */
export const MEDIA_LINK_STORED_BYTES_PER_DAY = 500 * 1024 * 1024;

/**
 * Runs at once on one replica, and for one user on one replica. Twice a user's bound stays under the
 * replica's, so two accounts cannot hold every slot. A describe of three links takes three.
 */
export const MEDIA_LINK_REPLICA_SLOTS: Readonly<Record<MediaLinkKind, number>> = {
  [MediaLinkKind.DESCRIBE]: 8,
  [MediaLinkKind.FETCH]: 3,
};
export const MEDIA_LINK_USER_SLOTS: Readonly<Record<MediaLinkKind, number>> = {
  [MediaLinkKind.DESCRIBE]: 3,
  [MediaLinkKind.FETCH]: 1,
};

/** The largest video file-service stores (its own `MAX_FILE_SIZE`). */
export const MEDIA_LINK_MAX_FILE_BYTES = 50 * 1024 * 1024;
/** The longest video file-service's pipeline watches, whatever the caller asks for. */
export const MEDIA_LINK_MAX_VIDEO_SECONDS = 1800;

/** The one picture of an image post: its size, the redirects followed and the time for each. */
export const MEDIA_LINK_MAX_IMAGE_BYTES = 10_000_000;
export const MEDIA_LINK_MAX_IMAGE_REDIRECTS = 3;
export const MEDIA_LINK_IMAGE_TIMEOUT_MS = 15_000;
/** A reply's `url` with one of these endings is a picture; with any other it is a video. */
export const MEDIA_LINK_IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
]);

/** Everything a stranger wrote is cut to these before it leaves this service. */
export const MEDIA_LINK_TITLE_MAX_CHARS = 300;
export const MEDIA_LINK_DESCRIPTION_MAX_CHARS = 4000;
export const MEDIA_LINK_UPLOADER_MAX_CHARS = 100;
export const MEDIA_LINK_MAX_TAGS = 30;
export const MEDIA_LINK_TAG_MAX_CHARS = 50;
export const MEDIA_LINK_THUMBNAIL_MAX_CHARS = 2048;
export const MEDIA_LINK_PRIVATE_HOST_SUFFIXES: readonly string[] = [
  '.local',
  '.internal',
  '.localhost',
];

export const MEDIA_LINK_MAX_CUES = 3000;
export const MEDIA_LINK_TRANSCRIPT_MAX_CHARS = 60_000;
export const MEDIA_LINK_CUE_LINE_MAX_CHARS = 500;
export const MEDIA_LINK_CAPTION_MAX_BYTES = 2 * 1024 * 1024;
export const MEDIA_LINK_CAPTION_MAX_LINES = 20_000;
/** Inline VTT/SRT tags (`<c>`, `<00:00:01.000>`, `<i>`): bounded, so it stays linear. */
export const MEDIA_LINK_CUE_TAG_PATTERN = /<[^<>]{0,100}>/gu;
export const MEDIA_LINK_CUE_ENTITIES: ReadonlyArray<readonly [string, string]> = [
  ['&nbsp;', ' '],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&amp;', '&'],
];
export const MEDIA_LINK_CUE_ARROW = '-->';
// eslint-disable-next-line security/detect-unsafe-regex -- anchored, every repeat bounded
export const MEDIA_LINK_CUE_TIME_PATTERN = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/u;

export const MEDIA_LINK_TEMP_PREFIX = 'claw-media-link-';

export const MEDIA_LINK_NO_CAPTION_TEXT: MediaLinkCaptions = {
  captionLanguage: null,
  captionSource: null,
  transcript: [],
};

// invariant(wire): hex characters of the watch URL's hash that a stored file and its tags carry
export const MEDIA_LINK_SOURCE_HASH_LENGTH = 16;
