import { FileFormat } from '@claw/shared-types';

import type { PlatformMediaFormat } from '../types/platform-media.types';

/** The types live-service hands a platform link back as; any other is made from one of them. */
export const PLATFORM_MEDIA_MIME: ReadonlyMap<PlatformMediaFormat, string> = new Map([
  ['mp3', 'audio/mpeg'],
  ['m4a', 'audio/mp4'],
  ['mp4', 'video/mp4'],
]);

/** What a link is fetched as before the converter works on it. */
export const PLATFORM_SOUND_BASE = FileFormat.MP3;
export const PLATFORM_PICTURE_BASE = FileFormat.MP4;
