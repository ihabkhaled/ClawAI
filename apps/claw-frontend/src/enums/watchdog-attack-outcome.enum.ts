/** What the server answered to a hostile request (wire values, ADR-278). */
export enum WatchdogAttackOutcome {
  REFUSED_AT_EDGE = 'refused-at-edge',
  RATE_LIMITED = 'rate-limited',
  REFUSED = 'refused',
  NOT_FOUND = 'not-found',
  REDIRECTED = 'redirected',
  SERVED = 'served',
  SERVER_ERROR = 'server-error',
  UNKNOWN = 'unknown',
}
