/** Result of checking one citation against a run's evidence. */
export enum CitationCheckStatus {
  /** The URL is in the run's evidence and the quote is in that source's text. */
  VERIFIED = 'VERIFIED',
  /** The URL is in the evidence; no quote was given, so only the URL was checked. */
  URL_ONLY = 'URL_ONLY',
  /** The URL is in the evidence but the quote is not in its text. */
  QUOTE_NOT_FOUND = 'QUOTE_NOT_FOUND',
  /** The URL is not part of the run's evidence. */
  URL_NOT_IN_EVIDENCE = 'URL_NOT_IN_EVIDENCE',
}
