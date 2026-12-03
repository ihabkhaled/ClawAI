/** What clamd's one-line answer to INSTREAM means. */
export enum HighlightClamdReply {
  CLEAN = 'CLEAN',
  INFECTED = 'INFECTED',
  /**
   * clamd's own limits, reported as a detection: `Heuristics.Limits.Exceeded.*` (MaxFileSize, MaxScanTime, a
   * recursion or size limit). Not an infection and not a clean file: the file could not be fully scanned.
   */
  LIMIT_EXCEEDED = 'LIMIT_EXCEEDED',
  /** Anything else, `... ERROR` included (for example a stream above clamd's own limit): no verdict. */
  NO_VERDICT = 'NO_VERDICT',
}
