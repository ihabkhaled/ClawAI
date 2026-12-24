export enum OAuthAppErrorCode {
  NOT_FOUND = 'PLUGIN_OAUTH_APP_NOT_FOUND',
  /** A catalogue slug is already served by another app. */
  SLUG_TAKEN = 'PLUGIN_OAUTH_APP_SLUG_TAKEN',
  /** A secret is needed for the chosen token method and none is stored or sent. */
  SECRET_REQUIRED = 'PLUGIN_OAUTH_APP_SECRET_REQUIRED',
  URL_BLOCKED = 'PLUGIN_OAUTH_APP_URL_BLOCKED',
}
