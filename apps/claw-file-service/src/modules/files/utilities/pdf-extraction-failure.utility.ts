import { PdfExtractionFailureCode } from '../../../common/enums/pdf-extraction-failure-code.enum';
import { PdfExtractionFailureError } from '../../../common/errors/pdf-extraction-failure.error';
import {
  DATABASE_ERROR_NAME_PREFIX,
  NUL_CHARACTER,
  PDF_EMPTY_MESSAGE,
  PDF_PASSWORD_PROTECTED_MESSAGE,
  PDF_TEXT_NOT_STORED_MESSAGE,
} from '../constants/pdf-extraction-failure.constants';
import { isPdfPasswordError } from './pdf-read-error.utility';

/** PostgreSQL refuses 0x00 in text (22021), so it is removed before any write. */
export function stripNulCharacters(text: string): string {
  return text.replaceAll(NUL_CHARACTER, '');
}

function messageOf(code: PdfExtractionFailureCode): string {
  return code === PdfExtractionFailureCode.EMPTY ? PDF_EMPTY_MESSAGE : PDF_TEXT_NOT_STORED_MESSAGE;
}

export function pdfFailure(code: PdfExtractionFailureCode): PdfExtractionFailureError {
  return new PdfExtractionFailureError(code, messageOf(code));
}

function isDatabaseRefusal(error: unknown): boolean {
  return error instanceof Error && error.name.startsWith(DATABASE_ERROR_NAME_PREFIX);
}

function otherFailureText(error: unknown): string {
  return stripNulCharacters(error instanceof Error ? error.message : 'Unknown processing error');
}

/**
 * The `extractionError` stored for a PDF that failed. Our own refusals and a database refusal become
 * `CODE: sentence`, never a raw database message; any other library sentence is kept as it was.
 */
export function describePdfExtractionFailure(error: unknown): string {
  if (error instanceof PdfExtractionFailureError) {
    return `${error.code}: ${error.message}`;
  }
  // Same detection as POST /files/extract-text; the library sentence ("No password given") is never kept.
  if (isPdfPasswordError(error)) {
    return `${PdfExtractionFailureCode.PASSWORD_PROTECTED}: ${PDF_PASSWORD_PROTECTED_MESSAGE}`;
  }
  if (isDatabaseRefusal(error)) {
    return `${PdfExtractionFailureCode.TEXT_NOT_STORED}: ${PDF_TEXT_NOT_STORED_MESSAGE}`;
  }
  return otherFailureText(error);
}

/** The `extractionError` for any file: a PDF gets the coded form, every other type keeps its own message. */
export function describeProcessingFailure(error: unknown, isPdf: boolean): string {
  if (isPdf) {
    return describePdfExtractionFailure(error);
  }
  return error instanceof Error ? error.message : 'Unknown processing error';
}
