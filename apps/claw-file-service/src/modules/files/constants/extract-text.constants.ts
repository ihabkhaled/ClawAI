/**
 * Bounds for stateless text extraction.
 *
 * Every number here caps work done on bytes that are never stored, so none of
 * it can be recovered by looking at a row afterwards — the request is the only
 * record, which is a reason to bound it rather than to trust it.
 */

/**
 * Longest base64 payload accepted, about 15MB of file.
 *
 * Smaller than the 50MB upload limit on purpose: an upload is a thing a person
 * chose to keep, while this runs whenever an agent reads a file, and the cost
 * is paid on every read.
 */
export const EXTRACT_TEXT_MAX_BASE64_LENGTH = 20_000_000;

/** Highest page number that may be named. */
export const EXTRACT_TEXT_MAX_PAGE = 10_000;

/**
 * Most pages one call may cover.
 *
 * A range is for reading part of a document. Asking for a thousand pages is
 * asking for the document, which is what omitting the range already does, at
 * a cost the caller can see.
 */
export const EXTRACT_TEXT_MAX_PAGE_SPAN = 100;

/**
 * Non-whitespace characters below which one page counts as having no text layer.
 *
 * Scanning is judged per page here, not on the document's total length. The
 * upload path's rule — whole text under `SCANNED_PDF_CHAR_THRESHOLD` — was
 * written for whole documents, and a page range is short by nature: measured
 * live, pages 2-3 of a real text PDF came back with their text AND
 * `isScanned: true`, because together they were under 100 characters. An agent
 * told that distrusts text it actually received.
 *
 * A page counts as scanned only if it carries almost nothing, and a range only
 * if every page in it does — so a title page reading "Chapter 1" does not make
 * a document look scanned.
 */
export const EXTRACT_TEXT_SCANNED_PAGE_MIN_CHARS = 20;

/**
 * Office formats the stateless read understands besides PDF.
 *
 * None of them has stable pages, so each reads as one page: the agent gets the
 * whole text (bounded by the parsers) and `totalPages: 1`, and a `pages` range on
 * one of them is ignored rather than answered with an empty page.
 */
/**
 * Most characters one office document may return.
 *
 * The parsers bound what they inflate (128 MB). 20M characters (~40 MB as a JS
 * string) lets a multi-million-character document be stored WHOLE: chat-service
 * no longer head-cuts it, it picks the passages relevant to each question
 * (ADR-219), so text thrown away here could never be found. Was 1M. A longer
 * text is still cut on a line boundary and ends with a line saying so, so the
 * reader never takes a cut document for a whole one. PDFs are also bounded by
 * PDF_TEXT_MAX_PAGES and PDF_TEXT_TIMEOUT_MS. Plain-text uploads were never cut
 * here: they are decoded whole, bounded only by the 50 MB upload limit.
 */
export const DOCUMENT_TEXT_MAX_CHARS = 20_000_000;

/**
 * Most PDF pages whose text is read in one pass, on upload and on extract-text.
 *
 * A crafted page tree can claim any number of pages; reading them all is a CPU
 * bill the file's owner chose for us. Pages past the cap are skipped and the
 * text ends with a line saying how many the document has. An explicit range is
 * clamped to the same number.
 */
export const PDF_TEXT_MAX_PAGES = 500;

/**
 * Wall-clock budget for reading one PDF's text.
 *
 * pdfjs cannot be cancelled mid-parse: on expiry the request is freed and the
 * parser is destroyed, but a parse that is spinning synchronously keeps its
 * thread until it yields. The budget stops WAITING, it does not preempt.
 */
export const PDF_TEXT_TIMEOUT_MS = 60_000;

export const DOCUMENT_TEXT_EXTENSIONS = ['.docx', '.xlsx', '.pptx', '.rtf'] as const;

/** The `name` of the error pdf.js throws for a document that needs a password. */
export const PDF_PASSWORD_ERROR_NAME = 'PasswordException';

/** pdf.js's own names for a document it cannot make sense of. */
export const PDF_DAMAGED_ERROR_NAMES: ReadonlySet<string> = new Set([
  'InvalidPDFException',
  'FormatError',
  'UnknownErrorException',
]);
