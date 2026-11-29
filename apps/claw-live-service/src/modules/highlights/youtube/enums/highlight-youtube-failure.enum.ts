/** What a refusal from Google means for the caller. Raw Google text never leaves the clients. */
export enum HighlightYoutubeFailure {
  /** The grant no longer works: refresh once, then the user connects again. */
  AUTH = 'AUTH',
  /** Our OAuth app or project is wrong: an administrator must fix it. */
  APP = 'APP',
  PROJECT_QUOTA = 'PROJECT_QUOTA',
  /** YouTube's own upload limit of one channel. */
  CHANNEL_LIMIT = 'CHANNEL_LIMIT',
  RATE_LIMITED = 'RATE_LIMITED',
  /** Network, timeout or 5xx. */
  TRANSIENT = 'TRANSIENT',
  CHANNEL_UNUSABLE = 'CHANNEL_UNUSABLE',
  METADATA = 'METADATA',
  REJECTED = 'REJECTED',
  UNRECOGNIZED = 'UNRECOGNIZED',
}
