/** The prefix file-service writes in `extractionError` for a PDF it could not keep (its own `PdfExtractionFailureCode`). */
export enum PdfExtractionFailureCode {
  EMPTY = 'PDF_EMPTY',
  TEXT_NOT_STORED = 'PDF_TEXT_NOT_STORED',
  PASSWORD_PROTECTED = 'PDF_PASSWORD_PROTECTED',
}
