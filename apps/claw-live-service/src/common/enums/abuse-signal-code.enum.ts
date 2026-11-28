/**
 * The abuse signals this service may report to auth-service (`POST /internal/abuse/signals`, ADR-233).
 * Only the one live-service can observe: another service's codes are not its to raise.
 */
export enum AbuseSignalCode {
  /** The SSRF guard refused a URL an authenticated user pasted because its host points inside our network. */
  SSRF_REFUSED = 'SSRF_REFUSED',
}
