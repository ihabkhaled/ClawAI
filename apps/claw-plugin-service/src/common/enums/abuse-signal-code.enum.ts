/**
 * The abuse signals this service may report to auth-service (`POST /internal/abuse/signals`, ADR-233).
 * Only the one plugin-service can observe: another service's codes are not its to raise.
 */
export enum AbuseSignalCode {
  /** The egress guard refused an MCP server URL an authenticated user registered or refreshed because its host points inside our network. */
  SSRF_REFUSED = 'SSRF_REFUSED',
}
