import {
  MARKDOWN_CODE_INDENT,
  MARKDOWN_LINE_BREAK_SPLIT,
  MARKDOWN_TABLE_LIMITS,
  MARKDOWN_TABLE_MARKER_CLOSE,
  MARKDOWN_TABLE_MARKER_OPEN,
} from '@/constants/markdown-table.constants';
import { MarkdownBlockKind } from '@/enums/markdown-block-kind.enum';
import type {
  MarkdownLine,
  MarkdownOpenTable,
  MarkdownScanState,
  MarkdownTableCutState,
  MarkdownTableLimits,
  MarkdownTableRow,
  ShortenedMarkdown,
} from '@/types/markdown-table.types';
import { scanMarkdownLine } from '@/utilities/markdown-block-scan.utility';
import { countDelimiterCells, countTableCells } from '@/utilities/markdown-table-cells.utility';
import { applyTableLimits } from '@/utilities/markdown-table-cut.utility';

function rowOf(info: MarkdownLine, line: number): MarkdownTableRow {
  return { line, start: info.contentStart, cells: countTableCells(info.content) };
}

/** The table this line opens under `header`, as micromark decides it, or null. */
function openedTable(
  header: { info: MarkdownLine; line: number } | null,
  info: MarkdownLine,
  line: number,
): MarkdownOpenTable | null {
  const cannotUnderline = info.isCode || info.isLazy || info.movedContainers;
  if (header === null || cannotUnderline || info.indent >= MARKDOWN_CODE_INDENT) {
    return null;
  }
  const columns = countDelimiterCells(info.content);
  const isCodeIndented = (header?.info.indent ?? 0) >= MARKDOWN_CODE_INDENT;
  if (columns === 0 || isCodeIndented || countTableCells(header.info.content) !== columns) {
    return null;
  }
  return {
    header: rowOf(header.info, header.line),
    delimiter: rowOf(info, line),
    rows: [],
    columns,
  };
}

/**
 * Adds a body line. A line that could itself underline a wider table widens this one, so a table
 * mistaken here for rows of another is never counted as cheaper than it is.
 */
function addRow(table: MarkdownOpenTable, info: MarkdownLine, line: number): void {
  table.columns = Math.max(table.columns, countDelimiterCells(info.content));
  table.rows.push(rowOf(info, line));
}

/** Walks the lines once, finding each table the way the parser will and charging it as it ends. */
function walkTables(cut: MarkdownTableCutState): void {
  const scan: MarkdownScanState = {
    containers: [],
    open: { kind: MarkdownBlockKind.None },
    lazyLines: 0,
  };
  const lineCount = Math.ceil(cut.parts.length / 2);
  let table: MarkdownOpenTable | null = null;
  let previous: { info: MarkdownLine; line: number } | null = null;
  for (let line = 0; line < lineCount; line += 1) {
    const info = scanMarkdownLine(scan, cut.parts[line * 2] ?? '');
    if (table !== null && !info.endsTable) {
      addRow(table, info, line);
      continue;
    }
    let isLazy = info.isLazy;
    if (table !== null && applyTableLimits(cut, table)) {
      // The cut closed the table with a blank line, so the parser reads nothing after it as lazy.
      isLazy = isLazy && scan.lazyLines === 0;
      scan.lazyLines = 0;
    }
    table = openedTable(previous, { ...info, isLazy }, line);
    if (table !== null) {
      scan.open = { kind: MarkdownBlockKind.Table };
      previous = null;
      continue;
    }
    const canHead = !info.isCode && !info.isHeading && info.content.trim() !== '';
    previous = canHead ? { info, line } : null;
  }
  if (table !== null) {
    applyTableLimits(cut, table);
  }
}

/**
 * Shortens the tables that would freeze the markdown parser, before it sees them. A document
 * whose tables are all within the limits comes back as the same string. Linear in its length.
 */
export function shortenMarkdownTables(
  markdown: string,
  limits: Readonly<MarkdownTableLimits> = MARKDOWN_TABLE_LIMITS,
): ShortenedMarkdown {
  // Every table has a delimiter line with a dash in it.
  if (!markdown.includes('-')) {
    return { markdown, tables: [] };
  }
  const cut: MarkdownTableCutState = {
    parts: markdown.split(MARKDOWN_LINE_BREAK_SPLIT),
    limits,
    remainingCost: limits.maxDocumentCost,
    tables: [],
    changed: false,
  };
  walkTables(cut);
  return { markdown: cut.changed ? cut.parts.join('') : markdown, tables: cut.tables };
}

/** The first `maxChars` of shortened markdown, never ending inside a table's placeholder. */
export function capShortenedMarkdown(markdown: string, maxChars: number): string {
  const capped = markdown.slice(0, maxChars);
  const open = capped.lastIndexOf(MARKDOWN_TABLE_MARKER_OPEN.charAt(0));
  return open >= 0 && !capped.includes(MARKDOWN_TABLE_MARKER_CLOSE, open)
    ? capped.slice(0, open)
    : capped;
}
