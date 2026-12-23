import { LANDSCAPE_TABLE_COLUMNS } from '../constants/document-render.constants';
import { BlockKind } from '../enums/document-node.enum';
import type { DocumentBlock, TableBlock } from '../types/markdown-document.types';
import { csvRows, padRows, strictCsvRows } from './csv-rows.utility';
import { flattenBlocks, inlineText, parseMarkdownDocument } from './markdown-document.utility';

/**
 * The first Markdown table in the text as rows of plain-text cells, header
 * first, or null when there is none. Tables inside lists and quotes count.
 */
export function firstTableRows(markdown: string): string[][] | null {
  const table = flattenBlocks(parseMarkdownDocument(markdown)).find(
    (block): block is TableBlock => block.kind === BlockKind.TABLE,
  );
  return table === undefined ? null : tableRows(table);
}

/** The widest row. A loop: spreading a very long table into Math.max overflows the stack. */
export function columnsOf(table: TableBlock): number {
  return table.rows.reduce(
    (most, row) => Math.max(most, row.length),
    Math.max(table.header.length, 1),
  );
}

/** A table as rows of plain-text cells, header first, padded to one width. */
export function tableRows(table: TableBlock): string[][] {
  const columns = columnsOf(table);
  const toRow = (cells: TableBlock['header']): string[] =>
    Array.from({ length: columns }, (_, index) => inlineText(cells.at(index) ?? []).trim());
  return [...(table.header.length > 0 ? [toRow(table.header)] : []), ...table.rows.map(toRow)];
}

/** Whether a table is too wide for an upright page. */
export function hasWideTable(blocks: DocumentBlock[]): boolean {
  return flattenBlocks(blocks).some(
    (block) => block.kind === BlockKind.TABLE && columnsOf(block) >= LANDSCAPE_TABLE_COLUMNS,
  );
}

/** The rows of a table block, or of a code block that holds CSV; null for any other block. */
export function rowsOfBlock(block: DocumentBlock): string[][] | null {
  if (block.kind === BlockKind.TABLE) {
    return tableRows(block);
  }
  const rows =
    block.kind === BlockKind.CODE && block.language === 'csv' ? csvRows(block.text) : null;
  return rows === null ? null : padRows(rows);
}

/** An answer's blocks, for a spreadsheet: bare CSV is one table, not one long line of text. */
export function tabularBlocks(blocks: DocumentBlock[], text: string): DocumentBlock[] {
  const hasTable = flattenBlocks(blocks).some((block) => rowsOfBlock(block) !== null);
  return hasTable || strictCsvRows(text) === null
    ? blocks
    : [{ kind: BlockKind.CODE, language: 'csv', text }];
}
