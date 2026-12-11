import type { SecurityActivityType } from '../enums/security-activity-type.enum';
import type { SessionOrigin } from './session.types';

export type SecurityActivityOrigin = Pick<
  SessionOrigin,
  'ipAddress' | 'countryCode' | 'userAgent' | 'os' | 'browser'
>;

export interface SecurityActivityAccount {
  /** A keyed hash of the address typed at sign-in. */
  accountKey: string;
  /** The same address, masked. */
  account: string;
}

/** One sign-in or session refresh. Metadata only: never a password or a token. */
export interface SecurityActivityRecord extends SecurityActivityOrigin, SecurityActivityAccount {
  at: string;
  type: SecurityActivityType;
  /** The login (session family) a refresh belongs to; null for a sign-in. */
  sessionId: string | null;
  client: string | null;
  /** A refresh only: where that login first came from. */
  start: SecurityActivityOrigin | null;
}

export interface SecurityActivityEntry extends SecurityActivityRecord {
  seq: number;
}

export interface SecurityActivityPage {
  head: number;
  entries: SecurityActivityEntry[];
}
