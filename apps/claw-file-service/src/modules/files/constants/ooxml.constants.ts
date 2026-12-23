import { MIME_TYPE_DOCX, MIME_TYPE_PPTX, MIME_TYPE_XLSX } from './file-processing.constants';

// Part names inside an OOXML container. Fixed by the ECMA-376 package layout,
// so these are format constants rather than configuration.

export const XLSX_SHARED_STRINGS_ENTRY = 'xl/sharedStrings.xml';
export const XLSX_WORKBOOK_ENTRY = 'xl/workbook.xml';
export const XLSX_WORKBOOK_LINKS_ENTRY = 'xl/_rels/workbook.xml.rels';
export const XLSX_WORKSHEETS_FOLDER = 'xl/worksheets/';
export const XLSX_WORKSHEET_ENTRY_PATTERN = /^xl\/worksheets\/sheet\d+\.xml$/;

export const DOCX_DOCUMENT_ENTRY = 'word/document.xml';

export const PPTX_SLIDE_ENTRY_PATTERN = /^ppt\/slides\/slide\d+\.xml$/;
export const PPTX_NOTES_ENTRY_PATTERN = /^ppt\/notesSlides\/notesSlide\d+\.xml$/;

/** The suffix a numbered part ends in; the digits before it order slides and sheets. */
export const OOXML_PART_SUFFIX = '.xml';

// Zip-bomb bounds for the OOXML path.
//
// An .xlsx is a ZIP and is user input, so it gets the same treatment as any
// other archive this service opens (ADR-053). These are in-memory limits rather
// than the extract-to-disk thresholds in zip-expansion.constants.ts, because
// nothing here is written out.
//
// Sized against reality, not against the format's theoretical maximum: a
// 5,000-row spreadsheet's sharedStrings.xml is well under a megabyte, and a
// 200-slide deck has roughly 400 parts. A file that exceeds these is not a
// document someone means a model to read.
export const OOXML_MAX_UNCOMPRESSED_ENTRY_BYTES = 64 * 1024 * 1024;
export const OOXML_MAX_TOTAL_TEXT_BYTES = 128 * 1024 * 1024;
export const OOXML_MAX_ENTRY_COUNT = 5000;

// The upload-time package check (ADR-262 addendum, G8). The central directory is read, never extracted.

/** The declared types the package check runs for. The macro types (.docm, .xlsm, .pptm) are not accepted at all. */
export const OOXML_MIME_TYPES: ReadonlySet<string> = new Set([
  MIME_TYPE_DOCX,
  MIME_TYPE_XLSX,
  MIME_TYPE_PPTX,
]);

/** The macro project of a macro-enabled Word, Excel or PowerPoint package, compared on the lower-cased part name. */
export const OOXML_MACRO_PROJECT_PART = 'vbaproject.bin';
/** A relationship part (`_rels/.rels`, `word/_rels/document.xml.rels`, ...). */
export const OOXML_RELATIONSHIP_PART_SUFFIX = '.rels';
/**
 * The only external relationship types that may leave the package: the link a reader clicks, written whole
 * (the transitional and the ISO strict namespace), lower-cased. Never a last-segment match.
 */
export const OOXML_ALLOWED_EXTERNAL_RELATIONSHIP_TYPES: ReadonlySet<string> = new Set([
  'http://schemas.openxmlformats.org/officedocument/2006/relationships/hyperlink',
  'http://purl.oclc.org/ooxml/officedocument/relationships/hyperlink',
]);
/** The encodings an OPC part may be written in. Anything else a part declares is refused. */
export const OOXML_ALLOWED_XML_ENCODINGS: ReadonlySet<string> = new Set([
  'utf-8',
  'utf8',
  'utf-16',
  'utf16',
]);
/** A real relationship part is a few KB; one that inflates past this is a bomb or not a document. */
export const OOXML_RELATIONSHIP_PART_MAX_BYTES = 1024 * 1024;
/** All relationship parts of one package together. */
export const OOXML_RELATIONSHIP_TOTAL_MAX_BYTES = 16 * 1024 * 1024;

export const ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
export const ZIP_CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
export const ZIP_LOCAL_HEADER_SIGNATURE = 0x04034b50;
/** A ZIP64 locator sits right before the end record; this service does not read ZIP64 and refuses it. */
export const ZIP64_END_LOCATOR_SIGNATURE = 0x07064b50;
export const ZIP64_END_LOCATOR_BYTES = 20;
/** The 16 / 32-bit "see the ZIP64 record" values. */
export const ZIP_SENTINEL_16 = 0xffff;
export const ZIP_SENTINEL_32 = 0xffffffff;
/** Part names of a real document are far shorter. */
export const OOXML_MAX_PART_NAME_BYTES = 512;
export const ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES = 22;
/** The comment after the end record is at most 65535 bytes, so the record starts within this of the end. */
export const ZIP_END_OF_CENTRAL_DIRECTORY_SEARCH_BYTES = 22 + 0xffff;
export const ZIP_CENTRAL_DIRECTORY_ENTRY_MIN_BYTES = 46;
export const ZIP_LOCAL_HEADER_MIN_BYTES = 30;
export const ZIP_METHOD_STORED = 0;
export const ZIP_METHOD_DEFLATED = 8;
export const ZIP_ENCRYPTED_FLAG = 0x1;

/** The tail of a file name kept in a stored name: with the clock and the id it stays under a filesystem's 255 bytes. */
export const STORED_NAME_TAIL_MAX_CHARS = 120;

export const UTF8_BOM_BYTES: readonly number[] = [0xef, 0xbb, 0xbf];
export const XML_WHITESPACE: ReadonlySet<string> = new Set([' ', '\t', '\n', '\r']);

/** A tab of the workbook: its name, and the link to the part that holds its cells. */
export const XLSX_SHEET_NAME = /\sname="([^"]*)"/u;
export const XLSX_SHEET_LINK = /\s\w+:id="([^"]*)"/u;
export const XLSX_LINK_ID = /\sId="([^"]*)"/u;
export const XLSX_LINK_TARGET = /\sTarget="([^"]*)"/u;

/** A cell's whole reference. */
export const XLSX_CELL_REFERENCE = /\br="([A-Z]{1,3}[1-9]\d{0,6})"/u;
/** A cell reference's column letters. */
export const XLSX_CELL_COLUMN = /\br="([A-Z]{1,3})\d+"/u;
// invariant(provider-limit): 26 column letters, the code before 'A', Excel's last column.
export const XLSX_COLUMN_LETTERS = 26;
export const XLSX_BEFORE_A = 64;
// invariant(provider-limit): the last column a worksheet can have.
export const XLSX_MAX_COLUMNS = 16_384;
