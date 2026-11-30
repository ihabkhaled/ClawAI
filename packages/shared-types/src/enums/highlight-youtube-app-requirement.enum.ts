/** What is still missing before the Google OAuth app can be used. */
export enum HighlightYoutubeAppRequirement {
  /** The server has no ENCRYPTION_KEY, so no secret can be stored. */
  ENCRYPTION_KEY = 'ENCRYPTION_KEY',
  CLIENT_ID = 'CLIENT_ID',
  /** No secret, or one that can no longer be opened: enter it again. */
  CLIENT_SECRET = 'CLIENT_SECRET',
  /** The server's address changed since the app was saved: save it again. */
  REDIRECT_URI = 'REDIRECT_URI',
}
