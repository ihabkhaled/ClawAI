/** Where an import is: nothing yet, previewed, written, or why it stopped. */
export enum ResearchCatalogImportOutcome {
  IDLE = 'IDLE',
  PREVIEWED = 'PREVIEWED',
  IMPORTED = 'IMPORTED',
  /** The safety scan refused the content (422). */
  REFUSED = 'REFUSED',
  /** The safety scan could not give a verdict (503): nothing was stored. */
  SCANNER_DOWN = 'SCANNER_DOWN',
  TOO_LARGE = 'TOO_LARGE',
  FAILED = 'FAILED',
}
