import { SessionClientKind } from '../enums/session-client-kind.enum';
import type { SessionOrigin } from '../types/session.types';

export const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const DEFAULT_REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
export const EXPIRY_PATTERN = /^(\d+)(s|m|h|d)$/u;
export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;
export const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;
export const TOKEN_TYPE = 'Bearer' as const;
/**
 * The longest a revocation or password-change marker write is waited for. The client queues for
 * ever while Redis is down (`maxRetriesPerRequest: null`), and no request may wait with it.
 */
export const REVOCATION_WRITE_TIMEOUT_MS = 2_000;

// REFRESH_REUSE_GRACE_MS and SESSION_ONLY_REFRESH_TTL_SECONDS are registry settings now (rule 76):
// `auth.refreshReuseGraceMs` and `auth.sessionOnlyRefreshTtlSeconds` in tunable-settings/settings/auth.settings.ts.
export const WEB_SESSION_CLIENT = {
  kind: SessionClientKind.WEB,
  name: 'ClawAI Web',
} as const;
export const VSCODE_SESSION_CLIENT = {
  kind: SessionClientKind.VSCODE,
  name: 'ClawAI for VS Code',
} as const;
export const CLI_SESSION_CLIENT = {
  kind: SessionClientKind.CLI,
  name: 'ClawAI CLI',
} as const;
/** A sign-in that did not say which app it is. It works as before; it is just not counted as WEB. */
export const UNKNOWN_SESSION_CLIENT = {
  kind: SessionClientKind.UNKNOWN,
  name: 'Unknown client',
} as const;
/** The clients `/auth/login` accepts. UNKNOWN is what saying nothing means, not an input. */
export const LOGIN_CLIENT_KINDS = [
  SessionClientKind.WEB,
  SessionClientKind.VSCODE,
  SessionClientKind.CLI,
] as const;
/**
 * Session kinds whose sign-in and token refresh do NOT mark a person online.
 * The command line also runs unattended (CI, runners, routines) and the server
 * cannot tell those runs apart, so only its heartbeat, which it sends during an
 * interactive run, says a person is there. Every other kind keeps marking
 * presence on sign-in and refresh, as before.
 */
export const HEARTBEAT_ONLY_PRESENCE_KINDS: readonly string[] = [SessionClientKind.CLI];

/** What a session records when its login had no HTTP request to read (ADR-204). */
export const UNKNOWN_SESSION_ORIGIN: SessionOrigin = {
  ipAddress: null,
  countryCode: null,
  userAgent: null,
  os: null,
  browser: null,
  deviceKind: null,
};
