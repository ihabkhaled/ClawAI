import {
  PDF_DAMAGED_ERROR_NAMES,
  PDF_PASSWORD_ERROR_NAME,
} from '../constants/extract-text.constants';

/** pdf.js refused to open the document without a password (or the one it has is wrong). */
export function isPdfPasswordError(error: unknown): boolean {
  return error instanceof Error && error.name === PDF_PASSWORD_ERROR_NAME;
}

/** pdf.js could open nothing readable: the document itself is broken. */
export function isDamagedPdfError(error: unknown): boolean {
  return error instanceof Error && PDF_DAMAGED_ERROR_NAMES.has(error.name);
}
