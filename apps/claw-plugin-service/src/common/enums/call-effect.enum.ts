/**
 * What a tool call may have done to the platform when it did not come back with an answer.
 * NOT_SENT: it surely failed before the request left (refused address, lookup, refused connection, no credential).
 * UNKNOWN: the request may have been delivered and acted on (our timeout, a cut connection, an oversized answer).
 * A call that was answered has neither: its result says what happened.
 */
export enum CallEffect {
  NOT_SENT = 'NOT_SENT',
  UNKNOWN = 'UNKNOWN',
}
