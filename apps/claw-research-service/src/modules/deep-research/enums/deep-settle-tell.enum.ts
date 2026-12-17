/** What telling auth-service about a settlement came to. */
export enum DeepSettleTell {
  /** Auth-service took it (or had nothing held for a release): done. */
  SENT = 'SENT',
  /** Auth-service's own "unknown request" answer: nothing to settle, an alert, never a loop. */
  UNKNOWN = 'UNKNOWN',
  /** Auth-service refused this one job (or a release came too early): it stays owed, the round goes on. */
  RETRY = 'RETRY',
  /** Auth-service is out of reach: it stays owed and the round stops. */
  OUTAGE = 'OUTAGE',
}
