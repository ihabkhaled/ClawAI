/** Why an OAuth sign-in did not finish, as plugin-service writes it in `?reason=`. */
export enum PluginOAuthReturnReason {
  Expired = 'expired',
  Denied = 'denied',
  Failed = 'failed',
}
