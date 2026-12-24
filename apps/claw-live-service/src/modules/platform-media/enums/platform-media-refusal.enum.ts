/** Why a platform link was not handed back. Every one has a sentence in platform-media-translations.ts. */
export enum PlatformMediaRefusal {
  DISABLED = 'DISABLED',
  FORMAT_OFF = 'FORMAT_OFF',
  RIGHTS_NOT_CONFIRMED = 'RIGHTS_NOT_CONFIRMED',
  UNSUPPORTED_LINK = 'UNSUPPORTED_LINK',
  BLOCKED_BY_SITE = 'BLOCKED_BY_SITE',
  NOT_PUBLIC = 'NOT_PUBLIC',
  LIVE_STREAM = 'LIVE_STREAM',
  DOWNLOAD_DISABLED = 'DOWNLOAD_DISABLED',
  TOO_LONG = 'TOO_LONG',
  TOO_LARGE = 'TOO_LARGE',
  LIMIT_REACHED = 'LIMIT_REACHED',
  /** The day's total size of stored link downloads, not the number of them. */
  STORAGE_LIMIT_REACHED = 'STORAGE_LIMIT_REACHED',
  UNSAFE_FILE = 'UNSAFE_FILE',
  NO_AUDIO_TRACK = 'NO_AUDIO_TRACK',
  NO_VIDEO_TRACK = 'NO_VIDEO_TRACK',
  VERIFY_FAILED = 'VERIFY_FAILED',
  BUSY = 'BUSY',
  TIMEOUT = 'TIMEOUT',
  UNAVAILABLE = 'UNAVAILABLE',
}
