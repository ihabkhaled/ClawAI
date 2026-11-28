/**
 * The abuse signals this service may report to auth-service (`POST /internal/abuse/signals`, ADR-233).
 * Only the one research-service can observe: another service's codes are not its to raise.
 */
export enum AbuseSignalCode {
  /** A URL an authenticated user named (typed, pasted, or sent to a user route) points inside our network. */
  SSRF_REFUSED = 'SSRF_REFUSED',
}
