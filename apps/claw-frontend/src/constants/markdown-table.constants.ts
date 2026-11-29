import type { MarkdownTableLimits } from '@/types/markdown-table.types';

/**
 * How much table one markdown document may draw.
 *
 * micromark records every table edit with a linear search (`EditMap.add`), so parsing is quadratic
 * in the number of cells in the WHOLE document, not per table. Measured on a developer desktop
 * (react-markdown + remark-gfm, 2026-11-29): 2,000 cells 75 ms, 4,000 cells 170 ms, 5,000 cells
 * 270 ms, 10,000 cells 1.7 s, 20,000 cells 5.6 s; 800 tables of 5x5 take 16.7 s.
 *
 * Rows and tables cost parser work of their own (4,000 one-column tables with no rows took 5.9 s),
 * so the document budget is spent in units: one per cell, `MARKDOWN_TABLE_ROW_COST` more per row
 * and `MARKDOWN_TABLE_COST` more per table. At the budget a whole production server render took
 * 0.26 to 0.54 s with plain cells and 1.1 to 1.4 s with 100,000 characters of formatted cells; a
 * phone is several times slower. A cell counted here is the larger of what the parser reads in a
 * row and what it draws in it: a short row is padded to the header width, and a long row is parsed
 * even though it is not drawn.
 */
export const MARKDOWN_TABLE_LIMITS: Readonly<MarkdownTableLimits> = {
  maxBodyRows: 500,
  maxColumns: 50,
  maxDocumentCost: 5_000,
  /** Past this many shortened tables, the rest join the last note's download. */
  maxNotices: 20,
};

export const MARKDOWN_TABLE_ROW_COST = 1;
export const MARKDOWN_TABLE_COST = 3;

/** The placeholder paragraph left after a shortened table. Private-use characters, no markdown. */
export const MARKDOWN_TABLE_MARKER_OPEN = '\u{E000}claw-table-';
export const MARKDOWN_TABLE_MARKER_CLOSE = '\u{E001}';
/** The placeholder of a removed table that has no note of its own. It renders as nothing. */
export const MARKDOWN_TABLE_SILENT_MARKER_INDEX = -1;

export const MARKDOWN_TABLE_DOWNLOAD_NAME = 'table.csv';
export const MARKDOWN_TABLE_CSV_MIME = 'text/csv;charset=utf-8';
/** A signed plain number cannot run as a formula, so it keeps its sign unmarked. */
export const MARKDOWN_TABLE_PLAIN_NUMBER = /^[+-]?\d[\d.,]*%?$/u;
/** What a spreadsheet may run as a formula, including the full-width forms. */
export const MARKDOWN_TABLE_FORMULA_START = /^[=+\-@\t\r＝＋－＠]/u;

/** Block structure of a markdown line, for the one-pass scan that runs before the parser. */
export const MARKDOWN_LINE_BREAK_SPLIT = /(\r\n|\r|\n)/u;
export const MARKDOWN_TAB_STOP = 4;
/** Quotes and lists tracked per line; a bound keeps the scan linear on a wall of markers. */
export const MARKDOWN_MAX_CONTAINER_DEPTH = 32;
/** Quote marks and spaces left in front of a line nested deeper than the tracked depth. */
export const MARKDOWN_LEFTOVER_QUOTES = /^[> \t]+/u;
/** Four columns of indentation start an indented code block; a footnote body needs the same. */
export const MARKDOWN_CODE_INDENT = 4;
export const MARKDOWN_FENCE_OPEN = /^(?:`{3,}|~{3,})/u;
export const MARKDOWN_FENCE_CLOSE = /^(?:`{3,}|~{3,})[ \t]*$/u;
export const MARKDOWN_LIST_MARKER = /^(?:[-+*]|(\d{1,9})[.)])(?=[ \t]|$)/u;
export const MARKDOWN_FOOTNOTE_DEFINITION = /^\[\^[^\]\s]{1,999}\]:/u;
/** A list marker with nothing after it. A blank line right under one closes the empty item. */
export const MARKDOWN_BARE_LIST_MARKER = /^(?:[-+*]|\d{1,9}[.)])$/u;
/** A paragraph made only of these takes no `===` underline: it is not a heading. */
export const MARKDOWN_LINK_DEFINITION = /^\[[^\]]{1,999}\]:[ \t]*[^ \t]/u;
export const MARKDOWN_ATX_START = /^#{1,6}(?:[ \t]|$)/u;
export const MARKDOWN_SETEXT_UNDERLINE = /^(?:=+|-+)[ \t]*$/u;
export const MARKDOWN_THEMATIC_BREAK = /^(?:\*{3,}|-{3,}|_{3,})$/u;
export const MARKDOWN_DELIMITER_CELL = /^[ \t]*:?-+:?[ \t]*$/u;

export const MARKDOWN_HTML_RAW_START = /^<(?:script|pre|style|textarea)(?=[ \t>]|$)/iu;
export const MARKDOWN_HTML_RAW_ENDS: readonly string[] = [
  '</script>',
  '</pre>',
  '</style>',
  '</textarea>',
];
export const MARKDOWN_HTML_DECLARATION_START = /^<![A-Za-z]/u;
export const MARKDOWN_HTML_BLOCK_NAME = /^<\/?([A-Za-z][A-Za-z0-9-]*)(?=[ \t]|\/?>|$)/u;
export const MARKDOWN_HTML_BLOCK_NAMES: ReadonlySet<string> = new Set(
  (
    'address article aside base basefont blockquote body caption center col colgroup dd details ' +
    'dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 ' +
    'head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option ' +
    'p param search section summary table tbody td tfoot th thead title tr track ul'
  ).split(' '),
);
/** Sticky pieces of one complete HTML tag, read left to right with no backtracking across pieces. */
export const MARKDOWN_HTML_TAG_NAME = /<\/?[A-Za-z][A-Za-z0-9-]*/uy;
export const MARKDOWN_HTML_SPACE = /[ \t]*/uy;
export const MARKDOWN_HTML_ATTRIBUTE_NAME = /[A-Za-z_:][A-Za-z0-9_.:-]*/uy;
export const MARKDOWN_HTML_ATTRIBUTE_VALUE = /(?:[^ \t"'=<>`]+|'[^']*'|"[^"]*")/uy;
