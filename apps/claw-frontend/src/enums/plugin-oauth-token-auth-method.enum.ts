/** How a platform's token address wants the app to prove itself. Mirrors plugin-service's OAuthTokenAuthMethod. */
export enum PluginOAuthTokenAuthMethod {
  ClientSecretPost = 'CLIENT_SECRET_POST',
  ClientSecretBasic = 'CLIENT_SECRET_BASIC',
  None = 'NONE',
}
