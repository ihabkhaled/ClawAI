import type { SignInStart } from '../types/connect-request.types';

/**
 * Starts the provider sign-in of one of the user's installs. An abstract class so it is the Nest token:
 * the OAuth module (K1) supplies the real one, tests hand a fake. The PKCE state, the cookie and the
 * authorize address are built there; this module only forwards them to the browser.
 */
export abstract class ConnectSignInPort {
  /** Throws when sign-in cannot start; the caller then reports "needs admin setup". */
  abstract startForInstall(
    userId: string,
    installId: string,
    connectRequestId: string,
  ): Promise<SignInStart>;
}
