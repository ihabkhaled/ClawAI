/**
 * Why a PDF upload ended `FAILED` for a reason this service names itself. Stored as the prefix of
 * `extractionError` (`PDF_EMPTY: ...`), the way archives store `ZIP_...:` codes, so a reader picks the
 * message from the code and never from the English sentence after it.
 */
export enum PdfExtractionFailureCode {
  /** The stored file has no bytes. */
  EMPTY = 'PDF_EMPTY',
  /** The text was read but the database refused to keep it. */
  TEXT_NOT_STORED = 'PDF_TEXT_NOT_STORED',
  /** The PDF is locked with a password (RC4 or AES); same code the extract-text route answers with. */
  PASSWORD_PROTECTED = 'PDF_PASSWORD_PROTECTED',
}
