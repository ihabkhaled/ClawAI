import {
  MARKDOWN_LINE_BREAK_SPLIT,
  MARKDOWN_TABLE_FORMULA_START,
  MARKDOWN_TABLE_PLAIN_NUMBER,
} from '@/constants/markdown-table.constants';
import { CSV_BYTE_ORDER_MARK } from '@/constants/observability-pages.constants';
import type { ShortenedTable, ShortenedTableLabels } from '@/types/markdown-table.types';
import { splitTableCells } from '@/utilities/markdown-table-cells.utility';

/**
 * One CSV cell. A value a spreadsheet would run as a formula gets a leading apostrophe, and every
 * cell is quoted, so a spreadsheet that splits on `;` cannot start a new cell inside one.
 */
export function markdownTableCsvCell(cell: string): string {
  const text = cell.trim().replaceAll('\\|', '|');
  const isFormula =
    MARKDOWN_TABLE_FORMULA_START.test(text) && !MARKDOWN_TABLE_PLAIN_NUMBER.test(text);
  return `"${(isFormula ? `'${text}` : text).replaceAll('"', '""')}"`;
}

function tableToCsvLines(source: string): string[] {
  return source
    .split(MARKDOWN_LINE_BREAK_SPLIT)
    .filter((_, index) => index % 2 === 0)
    .map((line) => splitTableCells(line).map(markdownTableCsvCell).join(','));
}

/** The full table(s) as CSV, an empty line between two, with a byte order mark for Excel. */
export function buildMarkdownTableCsv(sources: readonly string[]): string {
  const blocks = sources.map((source) => tableToCsvLines(source).join('\r\n'));
  return `${CSV_BYTE_ORDER_MARK}${blocks.join('\r\n\r\n')}\r\n`;
}

/**
 * The note's sentence: how much is shown, or that content is only in the download. A note that
 * also took later tables (past the note limit) cannot speak for one table's counts.
 */
export function shortenedTableMessage(table: ShortenedTable, labels: ShortenedTableLabels): string {
  if (table.shownColumns === 0 || table.sources.length > 1) {
    return labels.hidden;
  }
  return labels.shortened
    .replaceAll('{shownRows}', String(table.shownRows))
    .replaceAll('{totalRows}', String(table.totalRows))
    .replaceAll('{shownColumns}', String(table.shownColumns))
    .replaceAll('{totalColumns}', String(table.totalColumns));
}
