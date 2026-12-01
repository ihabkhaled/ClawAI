/**
 * Why a call the provider billed (a 200) gave nothing the user receives. Stored on the
 * platform-cost row and sent to the chunk route's caller: values are wire contract.
 */
export enum TranscriptionUnusableReason {
  EMPTY = 'EMPTY',
  THOUGHT_ONLY = 'THOUGHT_ONLY',
  /** Cut off at the granted output ceiling (`MAX_TOKENS`). */
  TRUNCATED = 'TRUNCATED',
  BLOCKED = 'BLOCKED',
  REFUSAL = 'REFUSAL',
  /** The answer arrived, but the user had cancelled. */
  CANCELLED = 'CANCELLED',
}
