import { AuthKind } from '../../../common/enums/auth-kind.enum';
import type { PlatformInstallRecord } from '../types/connect-request.types';

/** True when the install can run tools for its owner: switched on, and signed in when it needs an account. */
export function isConnected(
  authKind: AuthKind,
  install: PlatformInstallRecord | undefined,
): boolean {
  return install?.enabled === true && (authKind === AuthKind.NONE || install.hasCredential);
}
