/** What one call to a model service came to, told apart by whether money may have been spent. */
export enum HighlightChatOutcomeKind {
  OK = 'OK',
  /** The request never left: nothing was spent. */
  NOT_SENT = 'NOT_SENT',
  /** Refused with a 4xx (or an upstream refusal): nothing was charged. */
  REJECTED = 'REJECTED',
  /** A server error, a timeout, an abort or an unreadable answer: the cost is unknown. */
  UNKNOWN = 'UNKNOWN',
}
