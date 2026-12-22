/** The shape the user asked a linked or attached file to be handed back in (ADR-315). */
export enum LinkFileFormat {
  ORIGINAL = 'original',
  PNG = 'png',
  JPG = 'jpg',
  WEBP = 'webp',
  PDF = 'pdf',
  DOCX = 'docx',
  TXT = 'txt',
  MD = 'md',
  HTML = 'html',
  CSV = 'csv',
  JSON = 'json',
  XLSX = 'xlsx',
  PPTX = 'pptx',
  ZIP = 'zip',
}

/** What file-service actually did. Only DELIVERED carries a file; only RENDER_NEEDED carries text. */
export enum LinkFileResultCode {
  DELIVERED = 'DELIVERED',
  /** The real text of the source was read; file-generation-service still has to lay it out. */
  RENDER_NEEDED = 'RENDER_NEEDED',
  INVALID_LINK = 'INVALID_LINK',
  BLOCKED_ADDRESS = 'BLOCKED_ADDRESS',
  UNREACHABLE = 'UNREACHABLE',
  HTTP_ERROR = 'HTTP_ERROR',
  TIMED_OUT = 'TIMED_OUT',
  TOO_LARGE = 'TOO_LARGE',
  EMPTY = 'EMPTY',
  UNSUPPORTED_TYPE = 'UNSUPPORTED_TYPE',
  UNSUPPORTED_CONVERSION = 'UNSUPPORTED_CONVERSION',
  /** A smaller or resized copy was asked of something that is not an image. */
  CANNOT_RESIZE = 'CANNOT_RESIZE',
  UNREADABLE = 'UNREADABLE',
  REFUSED = 'REFUSED',
  SCANNER_UNAVAILABLE = 'SCANNER_UNAVAILABLE',
  FILE_NOT_FOUND = 'FILE_NOT_FOUND',
  /** The link is longer than this platform reads. */
  URL_TOO_LONG = 'URL_TOO_LONG',
  /** The file that would be handed back is over the storage limit. */
  OUTPUT_TOO_LARGE = 'OUTPUT_TOO_LARGE',
  /** A web page too deeply built to be read in the time allowed. */
  PAGE_TOO_COMPLEX = 'PAGE_TOO_COMPLEX',
  /** The user's role does not include files. */
  TABLE_TOO_LARGE = 'TABLE_TOO_LARGE',
  BUSY = 'BUSY',
  NOT_ALLOWED = 'NOT_ALLOWED',
  FAILED = 'FAILED',
}
