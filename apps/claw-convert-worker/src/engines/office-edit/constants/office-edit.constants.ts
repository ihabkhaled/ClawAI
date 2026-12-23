import { FileFormat } from '@claw/shared-types';

export const OFFICE_EDIT_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.DOCX,
  FileFormat.XLSX,
  FileFormat.PPTX,
]);

export const MAIN_PART: ReadonlyMap<FileFormat, string> = new Map([
  [FileFormat.DOCX, 'word/document.xml'],
  [FileFormat.XLSX, 'xl/workbook.xml'],
  [FileFormat.PPTX, 'ppt/presentation.xml'],
]);

export const PRESENTATION_PART = 'ppt/presentation.xml';
export const CONTENT_TYPES_PART = '[Content_Types].xml';
export const ROOT_RELS_PART = '_rels/.rels';

/** First bytes of a compound file: how an encrypted (or legacy binary) Office document starts. */
export const COMPOUND_FILE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);

export const ZIP_ENCRYPTED_BIT = 0x1;

/** Parts that run code or reach outside the package: refused, never edited. */
export const UNSAFE_PART_PATTERN =
  /(?:^|\/)(?:vbaproject\.bin|vbadata\.xml|connections\.xml)$|(?:^|\/)(?:activex|externallinks|querytables|webextensions)\/|(?:^|\/)embeddings\/[^/]*\.bin$/iu;

// invariant(security): Office finds a part by its relationship, so a macro or a link to another file works
// under any name. `aFChunk` is a whole file that Word reads in unseen when it opens the document.
export const UNSAFE_RELATIONSHIP_PATTERN =
  /\/(?:vbaProject|wordVbaData|activeXControlBinary|control|oleObject|externalLink\w*|xlMacrosheet|xlIntlMacrosheet|connections|queryTable|webextension\w*|aFChunk)$/iu;

// invariant(security): types of files and sheets that hold macros, Excel 4 ones too
export const UNSAFE_CONTENT_TYPE_PATTERN = /macroEnabled|vbaProject|activeX|macrosheet/iu;

export const SIGNATURE_PART_PATTERN = /^_xmlsignatures\//iu;

/** Matched against all field instructions of a part joined together, so split runs do not hide it. */
export const UNSAFE_FIELD_PATTERN = /\bDDE(?:AUTO)?\b/iu;

export const LINE_END = /\r\n?|\n/u;

/** What a word processor types where a request has the plain character, as a pattern. */
export const TYPESET_CHARS: ReadonlyMap<string, string> = new Map([
  [' ', '[ \\u00A0\\u2007\\u2009\\u202F]'],
  ["'", "['\\u2018\\u2019]"],
  ['"', '["\\u201C-\\u201F]'],
]);

export const RIGHT_TO_LEFT_LETTER =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
// invariant(wire): the order of a Word document's paragraph properties: these follow the direction
export const AFTER_BIDI: ReadonlySet<string> = new Set(
  (
    'adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc ' +
    'textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange'
  ).split(' '),
);
// invariant(wire): the same for the properties of a run
export const AFTER_RTL: ReadonlySet<string> = new Set(
  'cs em lang eastAsianLayout specVanish oMath rPrChange'.split(' '),
);
/** A look, and the same look for right-to-left letters. */
export const COMPLEX_LOOKS: readonly (readonly [string, string])[] = [
  ['b', 'bCs'],
  ['i', 'iCs'],
  ['sz', 'szCs'],
];

/** What tells who inserted, deleted or moved a paragraph mark. */
export const TRACKED_MARKS: ReadonlySet<string> = new Set([
  'ins',
  'del',
  'moveFrom',
  'moveTo',
  'rPrChange',
]);

/** What a new table row does not take from the row it is shaped like. */
export const ROW_OWN_ELEMENTS: readonly string[] = [
  'AlternateContent',
  'drawing',
  'pict',
  'object',
  'bookmarkStart',
  'bookmarkEnd',
  'commentRangeStart',
  'commentRangeEnd',
  'commentReference',
  'tblHeader',
];

/** Parts of a Word document that hold visible text. */
export const DOCX_TEXT_PART_PATTERN =
  /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/u;

export const OFFICE_RELATIONSHIP_NAMESPACE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';

/** Identity fields cleared when the user asks for metadata removal. */
export const IDENTITY_PROPERTIES: ReadonlySet<string> = new Set([
  'creator',
  'lastModifiedBy',
  'keywords',
  'description',
  'category',
  'Company',
  'Manager',
]);
export const PROPERTY_PARTS: readonly string[] = ['docProps/core.xml', 'docProps/app.xml'];
export const CUSTOM_PROPERTIES_PART = 'docProps/custom.xml';

// invariant(wire): the most rows the XLSX file format can hold
export const XLSX_MAX_ROWS = 1_048_576;
// invariant(wire): the most columns the XLSX file format can hold
export const XLSX_MAX_COLUMNS = 16_384;
// invariant(wire): the longest cell text the XLSX file format can hold
export const XLSX_MAX_CELL_CHARS = 32_767;

// invariant(wire): the longest formula the XLSX file format can hold
export const FORMULA_MAX_CHARS = 8192;
// invariant(security): references kept while looking for the formulas an edit changed, about 200 MB. A
// workbook of a few hundred kilobytes can name a billion; past this a formula counts as changed.
export const MAX_KEPT_REFERENCES = 2_000_000;
// invariant(security): comparisons made in that search, about a second; past this the rest counts as changed
export const MAX_SEARCH_STEPS = 100_000_000;

/**
 * One reference in a stored formula: a sheet in quotes or plain, then `B2`, `B2:C9`, `B:C` or `2:9`. A formula
 * has at most 8192 characters, and a plain name is only tried from its first letter.
 */
export const FORMULA_REFERENCE =
  // oxlint-disable-next-line security/detect-unsafe-regex
  /(?<![\p{L}\p{N}_.$\\'])(?:'((?:[^']|'')+)'!|([\p{L}\p{N}_.\\]+)!)?(\$?[A-Z]{1,3}\$?\d{1,7}(?![\p{L}\p{N}_.(])|\$?[A-Z]{1,3}(?=:)|\$?\d{1,7}(?=:))(?::(\$?[A-Z]{0,3}\$?\d{0,7}))?(?![\p{L}\p{N}_.(!])/gu;

/** The pieces of a formula that hold no reference: a text, or the column of a table in brackets. */
export const KEPT_IN_FORMULA = /("(?:[^"]|"")*"|\[[^\]]*\])/u;
/** `Jan:Dec!B2` runs over several sheets, quoted or not. */
export const SHEET_SPAN = /'[^']*:[^']*'!|[\p{L}\p{N}_.]:[\p{L}\p{N}_.]{1,31}!/u;
/** A sheet whose name holds a double quote: where a text starts could not be told. */
export const QUOTED_SHEET_WITH_QUOTE = /'[^']*"[^']*'!/u;

// invariant(wire): parts of a workbook without formulas; the calculation chain is dropped after an edit
export const SHEET_PARTS_LEFT_ALONE =
  /^xl\/(?:sharedStrings|styles|calcChain|metadata)\.xml$|^xl\/(?:theme|media|printerSettings|richData)\//u;
// invariant(wire): the elements of a workbook that hold a formula
export const FORMULA_ELEMENTS: readonly string[] = [
  'f',
  'formula',
  'formula1',
  'formula2',
  'definedName',
  'calculatedColumnFormula',
  'totalsRowFormula',
];
export const CHART_PART = /^xl\/charts\/chart\d*\.xml$/u;

// invariant(wire): built-in number formats of the XLSX file format that show a day
export const DATE_FORMAT_IDS: ReadonlySet<number> = new Set([14, 15, 16, 17, 22]);
// invariant(wire): the built-in "Text" format, in which digits are meant as text
export const TEXT_FORMAT_ID = 49;
/** Every part has a fixed length, so neither of these two can backtrack. */
// oxlint-disable-next-line security/detect-unsafe-regex
export const TYPED_DATE = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/u;
/** Digits as Excel itself would write the number: no leading zeros, nothing lost. */
// oxlint-disable-next-line security/detect-unsafe-regex
export const NUMBER_TEXT = /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,10})?$/u;

/** The only functions a new formula may call: arithmetic and text, nothing that reaches outside. */
export const SAFE_FORMULA_FUNCTIONS: ReadonlySet<string> = new Set(
  (
    'SUM SUMIF SUMIFS SUMPRODUCT AVERAGE AVERAGEIF MIN MAX COUNT COUNTA COUNTIF COUNTIFS ' +
    'ROUND ROUNDUP ROUNDDOWN ABS IF IFERROR AND OR NOT LEFT RIGHT MID LEN TRIM CONCATENATE ' +
    'UPPER LOWER TODAY VLOOKUP INDEX MATCH'
  ).split(' '),
);

// The shape of the edit plan message. What an admin tunes is `office-edit.maxOperations`.
// invariant(wire): the largest plan message the engine will parse
export const PLAN_MAX_BYTES = 1_048_576;
// invariant(wire): the longest single text field in a plan message
export const PLAN_MAX_TEXT = 10_000;
// invariant(wire): the most cells one row of a plan message carries
export const PLAN_MAX_ROW_CELLS = 200;
// invariant(wire): the most rows one operation of a plan message carries
export const PLAN_MAX_ROWS = 1000;
// invariant(wire): the most rows or columns a plan message may freeze
export const PLAN_MAX_FREEZE = 100;

export const OUTPUT_BASE_NAME = 'edited';
/** Entries are stamped with one fixed time so the same edit gives the same bytes. */
export const ENTRY_MTIME = new Date('2000-01-01T00:00:00Z');
