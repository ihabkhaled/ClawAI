import { type PdfExtractionFailureCode } from '../enums/pdf-extraction-failure-code.enum';

/** A PDF this service refuses to read, with the code that is stored on the file (not an HTTP error). */
export class PdfExtractionFailureError extends Error {
  constructor(
    public readonly code: PdfExtractionFailureCode,
    message: string,
  ) {
    super(message);
    this.name = 'PdfExtractionFailureError';
  }
}
