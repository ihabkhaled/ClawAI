/**
 * The abuse signals this service may report to auth-service (`POST /internal/abuse/signals`, ADR-233).
 * Only the one workspace-service can observe: another service's codes are not its to raise.
 */
export enum AbuseSignalCode {
  /** A provider base URL an authenticated user typed was refused and its host points inside our network. */
  SSRF_REFUSED = 'SSRF_REFUSED',
}
