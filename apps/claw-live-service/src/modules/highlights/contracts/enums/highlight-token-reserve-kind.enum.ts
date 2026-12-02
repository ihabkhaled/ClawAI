export enum HighlightTokenReserveKind {
  /** The estimate is counted on the user's window and will be settled or given back. */
  HELD = 'HELD',
  /** No window has room for the call: the job pauses on TOKENS. Nothing is counted. */
  EMPTY = 'EMPTY',
  /** The meter could not answer: the call is not made and is retried, never a pause. */
  UNAVAILABLE = 'UNAVAILABLE',
}
