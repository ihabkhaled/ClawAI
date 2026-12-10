export enum OAuthErrorCode {
  /** The plugin or server does not sign in with OAuth. */
  NOT_SUPPORTED = 'PLUGIN_OAUTH_NOT_SUPPORTED',
  /** It does, but there is no client id yet, or a stored URL cannot be used. */
  NOT_CONFIGURED = 'PLUGIN_OAUTH_NOT_CONFIGURED',
}
