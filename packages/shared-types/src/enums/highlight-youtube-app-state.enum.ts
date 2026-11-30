/** The Google OAuth app an administrator enters for YouTube uploads. */
export enum HighlightYoutubeAppState {
  /** The feature is present and waiting for the client id and secret. */
  NOT_CONFIGURED = 'NOT_CONFIGURED',
  /** Keys are stored; the app is switched off. */
  DISABLED = 'DISABLED',
  /** Keys are stored and the app is on. Uploads also need the policy's `uploadsEnabled`. */
  READY = 'READY',
}
