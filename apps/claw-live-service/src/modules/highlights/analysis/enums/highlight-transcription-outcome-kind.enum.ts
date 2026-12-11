/** What one speech-to-text call came to. */
export enum HighlightTranscriptionOutcomeKind {
  OK = 'OK',
  /** Busy, down or unanswered: worth another attempt later. */
  TRANSIENT = 'TRANSIENT',
  /** This audio is refused: asking again cannot help. */
  REJECTED = 'REJECTED',
  /**
   * The provider's content policy refused this piece's words. It is never sent again, and the
   * other pieces of its chunk are kept.
   */
  BLOCKED = 'BLOCKED',
  /**
   * Every provider refused its key or has no credit left. No piece of any chunk can be heard, so
   * the stage ends at once instead of retrying each chunk.
   */
  PROVIDER_REFUSED = 'PROVIDER_REFUSED',
}
