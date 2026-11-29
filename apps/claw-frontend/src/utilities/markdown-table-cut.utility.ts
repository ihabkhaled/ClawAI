import {
  MARKDOWN_BARE_LIST_MARKER,
  MARKDOWN_LEFTOVER_QUOTES,
  MARKDOWN_TABLE_COST,
  MARKDOWN_TABLE_MARKER_CLOSE,
  MARKDOWN_TABLE_MARKER_OPEN,
  MARKDOWN_TABLE_ROW_COST,
  MARKDOWN_TABLE_SILENT_MARKER_INDEX,
} from '@/constants/markdown-table.constants';
import type {
  MarkdownOpenTable,
  MarkdownTableCutState,
  MarkdownTablePlan,
  MarkdownTableRow,
  ShortenedTable,
} from '@/types/markdown-table.types';
import { countTableCells, truncateTableRow } from '@/utilities/markdown-table-cells.utility';

export function tableMarker(index: number): string {
  return `${MARKDOWN_TABLE_MARKER_OPEN}${String(index)}${MARKDOWN_TABLE_MARKER_CLOSE}`;
}

/** `parts` alternates lines and line breaks. */
function lineAt(parts: readonly string[], line: number): string {
  return parts[line * 2] ?? '';
}

function rowCost(cells: number): number {
  return cells + MARKDOWN_TABLE_ROW_COST;
}

/** How much of a table fits, or null when the whole table is within every limit. */
function planTable(
  state: MarkdownTableCutState,
  table: MarkdownOpenTable,
): MarkdownTablePlan | null {
  const { limits, remainingCost } = state;
  const { columns } = table;
  const cost = table.rows.reduce(
    (sum, row) => sum + rowCost(Math.max(row.cells, columns)),
    MARKDOWN_TABLE_COST + rowCost(columns),
  );
  const fits =
    columns <= limits.maxColumns &&
    table.rows.length <= limits.maxBodyRows &&
    cost <= remainingCost;
  if (fits) {
    state.remainingCost -= cost;
    return null;
  }
  const keptColumns = Math.min(columns, limits.maxColumns);
  // The header takes one of the rows the rest of the budget pays for.
  const affordableRows =
    Math.floor((remainingCost - MARKDOWN_TABLE_COST) / rowCost(keptColumns)) - 1;
  const keptRows = Math.max(0, Math.min(table.rows.length, limits.maxBodyRows, affordableRows));
  const isDrawn = affordableRows >= Math.min(table.rows.length, 1);
  if (isDrawn) {
    state.remainingCost -= MARKDOWN_TABLE_COST + rowCost(keptColumns) * (keptRows + 1);
  }
  return { keptColumns, keptRows, isDrawn };
}

/** The table's header and body lines without their quote, list or indent prefixes. */
function sourceOf(state: MarkdownTableCutState, table: MarkdownOpenTable): string {
  return [table.header, ...table.rows]
    .map((row) => lineAt(state.parts, row.line).slice(row.start))
    .join('\n');
}

function prefixOf(state: MarkdownTableCutState, row: MarkdownTableRow): string {
  return lineAt(state.parts, row.line).slice(0, row.start);
}

/** A placeholder paragraph of its own, in the same quote or list as the table it follows. */
function markerBlock(prefix: string, blankPrefix: string, index: number): string {
  const blank = blankPrefix.trimEnd();
  return `${blank}\n${prefix}${tableMarker(index)}\n${blank}`;
}

/**
 * A blank line in front of a table whose underline was shortened to exactly the cell count of the
 * line above: the two would otherwise start a table the limits never saw.
 */
function separateFromAbove(
  state: MarkdownTableCutState,
  table: MarkdownOpenTable,
  keptColumns: number,
): void {
  const above = lineAt(state.parts, table.header.line - 1).replace(MARKDOWN_LEFTOVER_QUOTES, '');
  if (table.header.line > 0 && countTableCells(above) === keptColumns) {
    const blank = prefixOf(state, table.delimiter).trimEnd();
    state.parts[table.header.line * 2] = `${blank}\n${lineAt(state.parts, table.header.line)}`;
  }
}

/** Empties the source lines `from` to `to`, including the line breaks between them. */
function removeLines(state: MarkdownTableCutState, from: number, to: number): void {
  for (let part = from * 2 + 1; part <= to * 2; part += 1) {
    state.parts[part] = '';
  }
}

/**
 * Records the note for a table that lost something visible, and returns its marker index. Past the
 * note limit the table joins the last note's download and gets no marker of its own.
 */
function addNotice(state: MarkdownTableCutState, notice: ShortenedTable): number | null {
  if (state.tables.length < state.limits.maxNotices) {
    state.tables.push(notice);
    return state.tables.length - 1;
  }
  state.tables.at(-1)?.sources.push(...notice.sources);
  return null;
}

function dropTable(
  state: MarkdownTableCutState,
  table: MarkdownOpenTable,
  notice: ShortenedTable,
): void {
  const prefix = prefixOf(state, table.header);
  const blankPrefix = prefixOf(state, table.delimiter);
  const lastLine = (table.rows.at(-1) ?? table.delimiter).line;
  // Something must stand where the table stood: it may be what closed a list or quote.
  const index = addNotice(state, notice) ?? MARKDOWN_TABLE_SILENT_MARKER_INDEX;
  const block = markerBlock(prefix, blankPrefix, index);
  // Under an empty list item the leading blank line would close the item, so it is left out.
  const above = lineAt(state.parts, table.header.line - 1).replace(MARKDOWN_LEFTOVER_QUOTES, '');
  state.parts[table.header.line * 2] = MARKDOWN_BARE_LIST_MARKER.test(above.trimEnd())
    ? block.slice(block.indexOf('\n') + 1)
    : block;
  removeLines(state, table.header.line, lastLine);
}

function drawShortTable(
  state: MarkdownTableCutState,
  table: MarkdownOpenTable,
  plan: MarkdownTablePlan,
  notice: ShortenedTable,
): boolean {
  const kept = [table.header, table.delimiter, ...table.rows.slice(0, plan.keptRows)];
  for (const row of kept) {
    state.parts[row.line * 2] = truncateTableRow(
      lineAt(state.parts, row.line),
      row.start,
      plan.keptColumns,
    );
  }
  if (plan.keptColumns < table.columns) {
    separateFromAbove(state, table, plan.keptColumns);
  }
  const lastKept = kept.at(-1) ?? table.delimiter;
  const lastLine = (table.rows.at(-1) ?? table.delimiter).line;
  // A table that only lost cells past its header width looks exactly as it did: no note.
  const looksComplete =
    notice.shownRows === notice.totalRows && notice.shownColumns === notice.totalColumns;
  const index = looksComplete ? null : addNotice(state, notice);
  if (index !== null) {
    const prefix = prefixOf(state, table.delimiter);
    state.parts[lastKept.line * 2] += `\n${markerBlock(prefix, prefix, index)}`;
  }
  if (lastLine > lastKept.line) {
    removeLines(state, lastKept.line, lastLine);
  }
  return index !== null;
}

/**
 * Charges a finished table against the document's budget, and cuts it when it does not fit.
 * Returns true when a blank line now closes the table, so the lines after it are read afresh.
 */
export function applyTableLimits(state: MarkdownTableCutState, table: MarkdownOpenTable): boolean {
  // The notice is built before anything is edited: the download holds the table as written.
  const plan = planTable(state, table);
  if (plan === null) {
    return false;
  }
  state.changed = true;
  const notice: ShortenedTable = {
    shownRows: plan.isDrawn ? plan.keptRows : 0,
    totalRows: table.rows.length,
    shownColumns: plan.isDrawn ? plan.keptColumns : 0,
    totalColumns: table.columns,
    sources: [sourceOf(state, table)],
  };
  if (plan.isDrawn) {
    return drawShortTable(state, table, plan, notice);
  }
  dropTable(state, table, notice);
  return true;
}
