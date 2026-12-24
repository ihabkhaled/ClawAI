import { FileFilterComparator, FileFormat, FileOpType } from '@claw/shared-types';

export const DATA_INPUT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.TXT,
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.XML,
  FileFormat.TOML,
  FileFormat.XLSX,
  FileFormat.ODS,
  FileFormat.PARQUET,
]);

export const DATA_OUTPUT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.XML,
  FileFormat.TOML,
  FileFormat.SQL,
  FileFormat.XLSX,
  FileFormat.ODS,
  FileFormat.PARQUET,
]);

export const DATA_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.FILTER,
  FileOpType.SORT,
  FileOpType.DEDUPE,
  FileOpType.COLUMNS,
  FileOpType.SHEETS,
  FileOpType.MERGE,
  FileOpType.SPLIT,
]);

/** Formats that hold exactly one table per file. */
export const ONE_TABLE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.PARQUET,
]);

/** Formats that are not compressed and write the name of its column next to every value. */
export const NAMED_VALUE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.TOML,
  FileFormat.XML,
  FileFormat.SQL,
]);

/** Formats that can carry a parsed tree as it is. */
export const TREE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.JSON,
  FileFormat.YAML,
  FileFormat.TOML,
  FileFormat.XML,
]);

export const ORDER_COMPARATORS: ReadonlySet<FileFilterComparator> = new Set([
  FileFilterComparator.GREATER,
  FileFilterComparator.LESS,
]);

export const DEFAULT_TABLE_NAME = 'data';

/** Delimiters tried on a CSV header line, in order of preference on a tie. */
export const CSV_DELIMITERS = [',', ';', '\t', '|'] as const;

/** A canonical decimal: converting it to a number and back gives the same text. */
// Linear: the two quantifiers are separated by a literal dot.
// eslint-disable-next-line security/detect-unsafe-regex
export const NUMBER_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

// invariant(math): decimal digits a double always keeps, and the most a spreadsheet stores
export const SAFE_DIGITS = 15;

/** A JavaScript object lists keys like these before all others, wherever they were written. */
export const INTEGER_KEY = /^(?:0|[1-9]\d{0,9})$/;

// Fixed length.
// eslint-disable-next-line security/detect-unsafe-regex
export const ISO_DATE_TEXT = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2})?$/;

/** The day a sheet's time of day falls on, as the workbook reader gives it. */
export const SHEET_TIME_DAY = '1899-12-31T';
// invariant(wire): sheets count 1900 as a leap year, so earlier days are not safe to write
export const XLSX_FIRST_DAY = Date.UTC(1900, 2, 1);

export const RTL_PATTERN = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

// Matching control characters is the point.
// eslint-disable-next-line no-control-regex
export const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export const XML_DOCTYPE = /<!DOCTYPE|<!ENTITY/i;

// invariant(wire): the most rows the XLSX file format can hold
export const XLSX_MAX_ROWS = 1_048_576;
// invariant(wire): the most columns the XLSX file format can hold
export const XLSX_MAX_COLUMNS = 16_384;
// invariant(wire): the longest cell text the XLSX file format can hold
export const XLSX_MAX_CELL_CHARS = 32_767;
// invariant(wire): the longest sheet name Excel can open
export const SHEET_NAME_MAX = 31;

/** invariant(wire): first bytes of a ZIP, of an OLE container (encrypted Office) and of Parquet. */
export const ZIP_MAGIC = Buffer.from([0x50, 0x4b]);
export const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);
export const PARQUET_MAGIC = Buffer.from('PAR1');

/**
 * Parts that make a workbook more than data. Printer settings and add-in notes are binary parts too, but
 * nothing runs or reads them, and any workbook that was ever printed has them.
 */
export const ACTIVE_PARTS =
  /vbaProject|activeX|externalLinks|(?<!\/(?:printerSettings|customProperty)\d{0,9})\.bin$/i;

/** Formats whose cells can be dates; elsewhere an ISO date is its own text. */
export const DATE_CELL_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.XLSX,
  FileFormat.ODS,
]);

// invariant(unit): characters a sheet column is drawn wide; the content itself is never cut
export const COLUMN_WIDTHS = { min: 8, max: 60 } as const;
// invariant(wire): points of one line of text in a sheet, and the tallest row it can have
export const ROW_HEIGHTS = { line: 15, max: 409 } as const;

/** Parquet compressions this worker can open. */
export const PARQUET_CODECS: ReadonlySet<string> = new Set([
  'UNCOMPRESSED',
  'SNAPPY',
  'GZIP',
  'ZSTD',
  'BROTLI',
]);

export const ODS_MIMETYPE = 'application/vnd.oasis.opendocument.spreadsheet';

/** invariant(wire): an integer this short fits a signed 64-bit column. */
export const PARQUET_INT_PATTERN = /^-?\d{1,18}$/;
