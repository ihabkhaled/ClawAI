/**
 * Why a call the provider billed, or may have billed, gave nothing anyone received. Stored on the
 * platform-cost row and sent to the chunk route's caller: values are wire contract.
 */
export enum TranscriptionUnusableReason {
  EMPTY = 'EMPTY',
  THOUGHT_ONLY = 'THOUGHT_ONLY',
  /** Cut off at the granted output ceiling (`MAX_TOKENS`). */
  TRUNCATED = 'TRUNCATED',
  BLOCKED = 'BLOCKED',
  REFUSAL = 'REFUSAL',
  /** The user had cancelled: the answer raced it, or the call was cut while in flight. */
  CANCELLED = 'CANCELLED',
  /** No answer before the deadline. Its usage is unknown, so the cost is an estimate. */
  TIMEOUT = 'TIMEOUT',
  /** The request was sent and the connection died: unknown usage, an estimate. */
  CONNECTION_LOST = 'CONNECTION_LOST',
  /** A good answer whose chunk caller had already left: real usage, booked here. */
  UNDELIVERED = 'UNDELIVERED',
}
