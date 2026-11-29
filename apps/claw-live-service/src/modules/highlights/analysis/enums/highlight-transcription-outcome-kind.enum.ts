/** What one speech-to-text call came to. */
export enum HighlightTranscriptionOutcomeKind {
  OK = 'OK',
  /** Busy, down or unanswered: worth another attempt later. */
  TRANSIENT = 'TRANSIENT',
  /** This audio is refused: asking again cannot help. */
  REJECTED = 'REJECTED',
}
