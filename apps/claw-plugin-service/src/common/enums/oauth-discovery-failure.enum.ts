/** Why discovery gave nothing. A code for the log, never shown to a user and never carrying a response body. */
export enum OAuthDiscoveryFailure {
  UNREACHABLE = 'UNREACHABLE',
  NO_METADATA = 'NO_METADATA',
  BAD_METADATA = 'BAD_METADATA',
  RESOURCE_MISMATCH = 'RESOURCE_MISMATCH',
  ISSUER_MISMATCH = 'ISSUER_MISMATCH',
  ENDPOINT_NOT_ALLOWED = 'ENDPOINT_NOT_ALLOWED',
  NO_PKCE = 'NO_PKCE',
  NO_CLIENT = 'NO_CLIENT',
  REGISTRATION_FAILED = 'REGISTRATION_FAILED',
}
