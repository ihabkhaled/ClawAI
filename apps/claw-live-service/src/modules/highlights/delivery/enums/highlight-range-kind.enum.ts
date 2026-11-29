/** What a request's Range header asks of one file. */
export enum HighlightRangeKind {
  FULL = 'FULL',
  PARTIAL = 'PARTIAL',
  /** The range starts past the end of the file: HTTP 416. */
  UNSATISFIABLE = 'UNSATISFIABLE',
}
