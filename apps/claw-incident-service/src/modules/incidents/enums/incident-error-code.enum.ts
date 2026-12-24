/** Every machine code this service answers with. Wire-stable. */
export enum IncidentErrorCode {
  /** The one answer for a missing, wrong, stale, replayed, revoked or foreign credential. */
  UNAUTHORIZED = 'INCIDENT_UNAUTHORIZED',
  /** The feature is off, or this account is not enrolled. The two are never told apart. */
  DISABLED = 'INCIDENT_DISABLED',
  BODY_TOO_LARGE = 'INCIDENT_BODY_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE = 'INCIDENT_UNSUPPORTED_MEDIA_TYPE',
  REQUEST_INVALID = 'INCIDENT_REQUEST_INVALID',
  RATE_LIMITED = 'INCIDENT_RATE_LIMITED',
  /** A limiter, the nonce store, the switches or the database could not answer: refused, never allowed. */
  UNAVAILABLE = 'INCIDENT_UNAVAILABLE',
  NOT_FOUND = 'INCIDENT_NOT_FOUND',
  KEY_LIMIT_REACHED = 'INCIDENT_KEY_LIMIT_REACHED',
  KEY_CONFLICT = 'INCIDENT_KEY_CONFLICT',
  VERSION_CONFLICT = 'INCIDENT_VERSION_CONFLICT',
  /** A result or a review for a fix request that is not in the state for it: unknown, expired, taken or done. */
  FIX_STATE_CONFLICT = 'INCIDENT_FIX_STATE_CONFLICT',
}
