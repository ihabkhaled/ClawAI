import { MediaLinkFailureCode } from '@claw/shared-types';

import {
  MEDIA_LINK_MAX_FILE_BYTES,
  MEDIA_LINK_STORED_BYTES_PER_DAY,
} from '../../media-links/constants/media-link.constants';
import { PlatformMediaFormat } from '../enums/platform-media-format.enum';
import { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';

export const PLATFORM_MEDIA_SETTINGS_READER = Symbol('PLATFORM_MEDIA_SETTINGS_READER');

export const PLATFORM_MEDIA_TEMP_PREFIX = 'claw-platform-media-';

export const PLATFORM_MEDIA_MIME: Readonly<Record<PlatformMediaFormat, string>> = {
  [PlatformMediaFormat.MP3]: 'audio/mpeg',
  [PlatformMediaFormat.M4A]: 'audio/mp4',
  [PlatformMediaFormat.MP4]: 'video/mp4',
};

/** The result's name in the run's own folder: a fixed one, never built from the request. */
export const PLATFORM_MEDIA_FILE_NAME: Readonly<Record<PlatformMediaFormat, string>> = {
  [PlatformMediaFormat.MP3]: 'handback.mp3',
  [PlatformMediaFormat.M4A]: 'handback.m4a',
  [PlatformMediaFormat.MP4]: 'handback.mp4',
};

const PROTOCOL = "[protocol~='^(https?|m3u8|m3u8_native|http_dash_segments)$']";
/**
 * Best audio alone, else the smallest thing with sound. Appended after the chat link profile, so this
 * `--format` wins over its video one. Only protocols yt-dlp reads itself.
 */
export const PLATFORM_MEDIA_AUDIO_FORMAT_ARGS: readonly string[] = [
  '--format',
  `ba[ext=m4a]${PROTOCOL}/ba${PROTOCOL}/w${PROTOCOL}`,
];

/** The containers ffmpeg may read here (the chat link download's output). */
export const PLATFORM_MEDIA_INPUT_FORMATS = 'mov,matroska,webm,mpegts,flv,aac,mp3,ogg,wav,flac';

export const PLATFORM_MEDIA_FFMPEG = 'ffmpeg';
export const PLATFORM_MEDIA_FFPROBE = 'ffprobe';
// invariant(security): caps what a child tool may print into memory; its result is a file, not stdout
export const PLATFORM_MEDIA_TOOL_MAX_OUTPUT_BYTES = 64 * 1024;
// invariant(wire): containers round a duration up by a frame or an encoder delay
export const PLATFORM_MEDIA_DURATION_SLACK_SECONDS = 2;

// invariant(unit): bytes in a megabyte, as the refusals count them
export const PLATFORM_MEDIA_BYTES_PER_MB = 1_048_576;
/** The largest file the shared download path and file-service take, as a refusal names it. */
export const PLATFORM_MEDIA_LARGEST_FILE_MB = Math.floor(
  MEDIA_LINK_MAX_FILE_BYTES / PLATFORM_MEDIA_BYTES_PER_MB,
);
/** What one user's link downloads may add to storage in a UTC day, as a refusal names it. */
export const PLATFORM_MEDIA_STORED_MB_PER_DAY = Math.floor(
  MEDIA_LINK_STORED_BYTES_PER_DAY / PLATFORM_MEDIA_BYTES_PER_MB,
);

export const PLATFORM_MEDIA_FROM_MEDIA_LINK: Readonly<
  Record<MediaLinkFailureCode, PlatformMediaRefusal>
> = {
  [MediaLinkFailureCode.UNSUPPORTED_LINK]: PlatformMediaRefusal.UNSUPPORTED_LINK,
  [MediaLinkFailureCode.BLOCKED_BY_PLATFORM]: PlatformMediaRefusal.BLOCKED_BY_SITE,
  [MediaLinkFailureCode.NOT_PUBLIC]: PlatformMediaRefusal.NOT_PUBLIC,
  [MediaLinkFailureCode.LIVE_STREAM]: PlatformMediaRefusal.LIVE_STREAM,
  [MediaLinkFailureCode.TOO_LONG]: PlatformMediaRefusal.TOO_LONG,
  [MediaLinkFailureCode.TOO_LARGE]: PlatformMediaRefusal.TOO_LARGE,
  [MediaLinkFailureCode.LIMIT_REACHED]: PlatformMediaRefusal.LIMIT_REACHED,
  [MediaLinkFailureCode.UNSAFE_FILE]: PlatformMediaRefusal.UNSAFE_FILE,
  [MediaLinkFailureCode.TIMEOUT]: PlatformMediaRefusal.TIMEOUT,
  [MediaLinkFailureCode.UNAVAILABLE]: PlatformMediaRefusal.UNAVAILABLE,
  [MediaLinkFailureCode.DOWNLOAD_DISABLED]: PlatformMediaRefusal.DOWNLOAD_DISABLED,
};
