/** What one unit of work came to. */
export enum HighlightUnitOutcomeKind {
  DONE = 'DONE',
  RETRY = 'RETRY',
  FAIL = 'FAIL',
  PAUSE = 'PAUSE',
}
