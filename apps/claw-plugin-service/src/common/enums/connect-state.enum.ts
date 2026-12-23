/** What the Connect choice leaves the user to do next. */
export enum ConnectNextStep {
  /** The browser opens `authorizeUrl` in a new tab. */
  SIGN_IN = 'SIGN_IN',
  /** The platform needs a key or token pasted on its page (`installId` names the install). */
  ENTER_CREDENTIAL = 'ENTER_CREDENTIAL',
  /** Nothing more to do: the request is already CONNECTED. */
  CONNECTED = 'CONNECTED',
  /** An admin has not set up the sign-in app yet. */
  NEEDS_ADMIN_SETUP = 'NEEDS_ADMIN_SETUP',
}
