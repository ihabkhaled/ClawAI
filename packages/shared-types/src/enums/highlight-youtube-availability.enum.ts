/** Whether "upload to my YouTube" applies here. Download is always possible. */
export enum HighlightYoutubeAvailability {
  AVAILABLE = 'AVAILABLE',
  /** No Google OAuth app is configured by an administrator. */
  NOT_CONFIGURED = 'NOT_CONFIGURED',
  /** Uploads are switched off by policy. */
  DISABLED = 'DISABLED',
  /** A YouTube-link source is never uploaded. */
  SOURCE_IS_YOUTUBE = 'SOURCE_IS_YOUTUBE',
}
