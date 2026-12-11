/** The sign-in feed of auth-service (`GET /api/v1/internal/security-activity`). Metadata only. */

export type AuthActivityType = 'sign-in-ok' | 'sign-in-failed' | 'session-refresh';

export interface AuthOrigin {
  ipAddress: string | null;
  countryCode: string | null;
  userAgent: string | null;
  os: string | null;
  browser: string | null;
}

export interface AuthActivityEntry extends AuthOrigin {
  seq: number;
  /** ISO time. */
  at: string;
  type: AuthActivityType;
  /** A keyed hash of the address typed at sign-in: groups an account without storing the address. */
  accountKey: string;
  /** The same address, masked, for a person to read. */
  account: string;
  /** The login a refresh belongs to; null for a sign-in. */
  sessionId: string | null;
  client: string | null;
  /** A refresh only: where that login first came from. */
  start: AuthOrigin | null;
}

export interface AuthActivityPage {
  /** The newest sequence number the feed holds. */
  head: number;
  entries: AuthActivityEntry[];
}

export type AuthActivityFetcher = (after: number) => Promise<AuthActivityPage>;
