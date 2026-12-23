/** What the user picks on the "connect first" card. Mirrors plugin-service's connect-request decision. */
export enum PluginConnectChoice {
  Connect = 'CONNECT',
  NotNow = 'NOT_NOW',
  NeverSuggest = 'NEVER_SUGGEST',
}

/** Where a connect request stands. Only PENDING can still be answered. */
export enum PluginConnectStatus {
  Pending = 'PENDING',
  Connected = 'CONNECTED',
  Declined = 'DECLINED',
  Expired = 'EXPIRED',
}

/** What Connect leaves the user to do. Mirrors plugin-service's ConnectNextStep. */
export enum PluginConnectNextStep {
  SignIn = 'SIGN_IN',
  EnterCredential = 'ENTER_CREDENTIAL',
  Connected = 'CONNECTED',
  NeedsAdminSetup = 'NEEDS_ADMIN_SETUP',
}

/** What the card is showing: the question, a sign-in in progress, or the result. */
export enum PluginConnectPhase {
  Ask = 'ask',
  Opening = 'opening',
  Waiting = 'waiting',
  Connected = 'connected',
  Finished = 'finished',
  Expired = 'expired',
}
