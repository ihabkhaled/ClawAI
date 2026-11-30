/** The abuse signals this service may report to auth-service (`POST /internal/abuse/signals`, ADR-233). */
export enum AbuseSignalCode {
  /** A link the user typed into a chat points inside our network. */
  SSRF_REFUSED = 'SSRF_REFUSED',
}
