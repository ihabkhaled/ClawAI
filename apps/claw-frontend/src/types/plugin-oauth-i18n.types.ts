/** OAuth sign-in for plugins and own MCP servers (plugin-oauth-translations.ts). */
export type PluginsOAuthLocaleTranslation = {
  signIn: string;
  signInTo: string;
  starting: string;
  signedIn: string;
  notSignedIn: string;
  sheetTitle: string;
  sheetHelp: string;
  result: {
    connectedTitle: string;
    connectedNamedTitle: string;
    connected: string;
    connectedServer: string;
    failedTitle: string;
    expired: string;
    denied: string;
    failed: string;
    dismiss: string;
  };
  errors: {
    notSupported: string;
    notConfigured: string;
    unsafeUrl: string;
    signInRequired: string;
    reviewChanged: string;
  };
  form: {
    methodLabel: string;
    methodKey: string;
    methodOAuth: string;
    help: string;
    authorizeUrl: string;
    tokenUrl: string;
    clientId: string;
    scopes: string;
    scopesHelp: string;
    redirectLabel: string;
    redirectHelp: string;
    submit: string;
  };
  added: { title: string; description: string; later: string };
  review: { notice: string; approve: string };
};
