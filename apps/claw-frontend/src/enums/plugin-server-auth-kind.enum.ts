/** How a user's own MCP server is reached: open, with one header key, or by OAuth sign-in. */
export enum PluginServerAuthKind {
  None = 'NONE',
  ApiKey = 'API_KEY',
  OAuth2Pkce = 'OAUTH2_PKCE',
}
