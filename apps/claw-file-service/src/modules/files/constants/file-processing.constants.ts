export const MIME_TYPE_PDF = 'application/pdf';
export const MIME_TYPE_DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MIME_TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const MIME_TYPE_PPTX =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export const MIME_TYPE_ODT = 'application/vnd.oasis.opendocument.text';
export const MIME_TYPE_ODS = 'application/vnd.oasis.opendocument.spreadsheet';
export const MIME_TYPE_ODP = 'application/vnd.oasis.opendocument.presentation';
export const MIME_TYPE_EPUB = 'application/epub+zip';
export const MIME_TYPE_PARQUET = 'application/vnd.apache.parquet';
export const MIME_TYPE_STL = 'model/stl';

/** The three OpenDocument types: one reader takes the text out of all of them. */
export const OPEN_DOCUMENT_MIME_TYPES: ReadonlySet<string> = new Set([
  MIME_TYPE_ODT,
  MIME_TYPE_ODS,
  MIME_TYPE_ODP,
]);

const UNREAD_CONVERTIBLE_TEXT =
  '[This file is stored but its text was not read. It can be converted to a readable format.]';
/** Binary formats with no reader here, and what a model is shown for one: never its bytes as text. */
export const UNREAD_BINARY_TEXT_BY_MIME: ReadonlyMap<string, string> = new Map([
  [MIME_TYPE_EPUB, UNREAD_CONVERTIBLE_TEXT],
  [MIME_TYPE_PARQUET, UNREAD_CONVERTIBLE_TEXT],
  [MIME_TYPE_STL, '[This 3D model is stored but its contents were not read.]'],
]);

// Browsers disagree on which of these they send for a .rtf file, so both are
// treated as RTF rather than trusting one and decoding the other as plain text.
export const RTF_MIME_TYPES = ['application/rtf', 'text/rtf'] as const;

// Formats whose raw bytes mean nothing to a language model, so a row carrying
// no extracted text for one of these has not really been processed regardless
// of what its status column says.
export const EXTRACTION_REQUIRED_MIME_TYPES = new Set<string>([
  MIME_TYPE_PDF,
  MIME_TYPE_DOCX,
  MIME_TYPE_XLSX,
  MIME_TYPE_PPTX,
  ...OPEN_DOCUMENT_MIME_TYPES,
  ...RTF_MIME_TYPES,
]);

// A row left PROCESSING for longer than this lost its worker — the container
// restarted mid-extraction, or the process died. Nothing else would ever move
// it, and a permanently unfinished row keeps the file-list poller alive.
// Comfortably above OCR_TIMEOUT_MS (30s default) so a slow-but-live extraction
// is never reaped out from under itself.
export const STALE_PROCESSING_TIMEOUT_MS = 10 * 60 * 1000;
// A row still PENDING after this never began extraction (the process died between the row and the
// job, or the first status write failed). Far above the longest legitimate wait: an uploaded
// archive waits PENDING for its turn behind the one expansion slot, and every expansion is bounded.
export const STALE_PENDING_TIMEOUT_MS = 6 * 60 * 60 * 1000;
/** The reason stored on a row whose extraction never began. */
export const EXTRACTION_NEVER_STARTED_MESSAGE =
  'Extraction never started: the file was stored but processing did not begin';
/** The reason stored on a row whose extraction a restart ended. */
export const EXTRACTION_INTERRUPTED_MESSAGE =
  'Extraction did not finish before the service restarted';

// A scanned PDF is drawn page by page and each page read by OCR. Capped so a
// 300-page scan cannot hold a worker for minutes.
export const SCANNED_PDF_OCR_MAX_PAGES = 10;
export const SCANNED_PDF_RENDER_SCALE = 2;
