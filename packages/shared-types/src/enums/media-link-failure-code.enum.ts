/** Why a platform link could not be read or fetched. Shown to the user as a translated sentence. */
export enum MediaLinkFailureCode {
  UNSUPPORTED_LINK = 'UNSUPPORTED_LINK',
  BLOCKED_BY_PLATFORM = 'BLOCKED_BY_PLATFORM',
  NOT_PUBLIC = 'NOT_PUBLIC',
  LIVE_STREAM = 'LIVE_STREAM',
  TOO_LONG = 'TOO_LONG',
  TOO_LARGE = 'TOO_LARGE',
  LIMIT_REACHED = 'LIMIT_REACHED',
  UNSAFE_FILE = 'UNSAFE_FILE',
  TIMEOUT = 'TIMEOUT',
  UNAVAILABLE = 'UNAVAILABLE',
}
