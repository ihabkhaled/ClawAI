/** What pressing Connect on the connections page led to. */
export enum PluginConnectStartKind {
  /** The provider's sign-in page is the next step. */
  SignIn = 'sign-in',
  /** The platform does not sign in with OAuth: its own page asks for the key. */
  OpenDetails = 'open-details',
}
