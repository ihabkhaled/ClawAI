import { FileFormat } from '@claw/shared-types';

// invariant(wire): file format rules fixed by RFC 5545, RFC 2426, OCF and ODF.
export const CONTENT_LINE_MAX_OCTETS = 75;
export const CRLF = '\r\n';
// invariant(math): a reader's contents list shows about this much of an untitled chapter's first line.
export const UNTITLED_MAX_CHARS = 80;
export const EPUB_MIMETYPE = 'application/epub+zip';
export const ODT_MIMETYPE = 'application/vnd.oasis.opendocument.text';
export const ICS_PRODUCT_ID = '-//ClawAI//File Studio//EN';
export const STL_HEADER = 'ClawAI binary STL, units: mm';
// invariant(wire): binary STL layout.
export const STL_HEADER_BYTES = 80;
export const STL_TRIANGLE_BYTES = 50;
// invariant(math): segments of a round wall; 64 keeps a printed circle smooth.
export const STL_CIRCLE_SEGMENTS = 64;
// invariant(math): coordinates are rounded to 1 micrometre so shared edges stay equal.
export const STL_PRECISION = 1000;

export const RTL_LANGUAGES: ReadonlySet<string> = new Set(['ar', 'fa', 'he', 'ur', 'ps', 'yi']);

/** Inputs that are unpacked or parsed for their text. */
export const DOCUMENT_INPUTS: readonly FileFormat[] = [
  FileFormat.DOCX,
  FileFormat.ODT,
  FileFormat.RTF,
  FileFormat.EPUB,
];

export const SUBTITLE_FORMATS: readonly FileFormat[] = [FileFormat.SRT, FileFormat.VTT];

/** What a JSON content spec can be turned into. */
export const SPEC_OUTPUTS: readonly FileFormat[] = [
  FileFormat.ICS,
  FileFormat.VCF,
  FileFormat.SRT,
  FileFormat.VTT,
  FileFormat.IPYNB,
  FileFormat.TEX,
  FileFormat.EPUB,
  FileFormat.STL,
  FileFormat.ODT,
  FileFormat.RTF,
];

/** What plain or Markdown text can be turned into without a model. */
export const TEXT_OUTPUTS: readonly FileFormat[] = [
  FileFormat.EPUB,
  FileFormat.ODT,
  FileFormat.RTF,
];

export const MINUTE_MS = 60_000; // invariant(unit): the number of milliseconds in one minute
export const DAY_MS = 86_400_000; // invariant(unit): the number of milliseconds in one day
/** RFC 5545 weekday names. */
export const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** `MO`, or the first, second ... or last one of the month: `1MO`, `-1FR`. */
export const MONTH_WEEKDAY = /^(-1|[1-5])?(MO|TU|WE|TH|FR|SA|SU)$/u;
// invariant(wire): years of clock changes written into a file. Further ahead no country has fixed
// them, and a calendar program looks the zone up by its name.
export const ZONE_YEARS_AHEAD = 10;
// invariant(wire): the years a zone's clock changes are worked out for. Tz data holds none before
// 1970 that a calendar uses, and walking every day from the year 0001 to 9999 took 23 s for one zone.
export const ZONE_FIRST_YEAR = 1970;
export const ZONE_LAST_YEAR = 2100;

export const ODF = 'urn:oasis:names:tc:opendocument:xmlns:';
export const XHTML_BLOCKS: ReadonlySet<string> = new Set([
  'p',
  'div',
  'li',
  'br',
  'tr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'blockquote',
  'table',
]);
/** The blocks of those that follow each other without a blank line. */
export const XHTML_LINES: ReadonlySet<string> = new Set(['br', 'li', 'div']);
/** Table cells of ODF and XHTML. */
export const TABLE_CELLS: ReadonlySet<string> = new Set([
  'table-cell',
  'covered-table-cell',
  'td',
  'th',
]);

/**
 * Markup a cue may carry: SRT and VTT tags, VTT times, and any HTML tag that has attributes or is
 * closed. "x <5" and "<b and c>" match nothing. Linear: no part can match a `<`.
 */
export const CUE_TAG =
  // eslint-disable-next-line security/detect-unsafe-regex -- flat alternatives, each repetition ends at a different character
  /<\/[a-z][a-z0-9]*\s*>|<\d{2}[\d:.]*>|<(?:b|i|u|s|c|em|strong|ruby|rt|br|p|div|span|font|script|style|svg)(?:\.[^\s<>]*)?\s*\/?>|<(?:v|lang)(?:\.[^\s<>]*)?[ \t][^<>\n]*>|<[a-z][a-z0-9]*\s+[a-z-]+\s*=[^<>\n]*>/giu;
