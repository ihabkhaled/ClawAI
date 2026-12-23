import type { WorkbookCells, WorkbookSheet } from '../../chat-messages/types/workbook-cells.types';
import {
  DATA_NOT_ORDERS,
  deletedLinesSchema,
  removalAnswerSchema,
} from '../constants/office-edit-plan.constants';
import type {
  DeletedLines,
  PlannedOperation,
  PlannerPrompt,
  RemovedLine,
} from '../types/file-route.types';
import { jsonObject } from './json-answer.utility';
import { placeOf, sheetNamed } from './workbook-cells.utility';

export function isDeletion({ kind }: PlannedOperation): boolean {
  return kind === 'delete_rows' || kind === 'delete_columns';
}

/**
 * A second look before anything is deleted, by a question that shows only the request and what would go. Asked
 * for a row the sheet does not hold, a planner takes the nearest one: tea for coffee.
 */
export function removalQuestion(
  request: string,
  removed: readonly RemovedLine[],
): PlannerPrompt<boolean> {
  const parts = removed.map(({ line, words }, index) => {
    const place = `${typeof line === 'number' ? 'row' : 'column'} ${String(line)}`;
    return `${String(index + 1)}. ${place}, which holds ${JSON.stringify(words)}`;
  });
  return {
    prompt: [
      'A program is about to delete these rows or columns of a sheet, because of the request below. Check each one.',
      'For each: is it the very thing the request asks to remove? Another language or another word for the same thing counts. Something that is only similar, or of the same kind, does not: tea is not coffee. An empty text is an empty row. A request that names rows or columns by number, place or a rule asks for those it fits, and one that keeps only some of them asks for all the others.',
      `Answer with JSON only: {"asked":[true or false for each, in this order]}. ${DATA_NOT_ORDERS}`,
      `REQUEST: ${JSON.stringify(request)}`,
      'ABOUT TO GO:',
      ...parts,
    ].join('\n'),
    parse: (raw) => {
      const answer = removalAnswerSchema.safeParse(jsonObject(raw));
      return answer.success && answer.data.asked.length === removed.length
        ? answer.data.asked.every(Boolean)
        : null;
    },
  };
}

/** What stands in one row or column, in the order it is read. */
function wordsOf(sheet: WorkbookSheet, line: number | string): string[] {
  return sheet.cells
    .filter(({ ref }) =>
      typeof line === 'number' ? placeOf(ref).row === line : ref.replace(/\d+$/u, '') === line,
    )
    .map(({ value, formula }) => (value === '' && formula !== undefined ? `=${formula}` : value))
    .filter((value) => value.trim() !== '');
}

/** The lines one planned operation names, each with what the planner says stands there. */
function linesOf(operation: PlannedOperation): { line: number | string; was: string }[] | null {
  const read = deletedLinesSchema.safeParse(operation);
  if (!read.success) {
    return null;
  }
  const { rows, columns, was } = read.data;
  const lines = operation['kind'] === 'delete_rows' ? rows : columns;
  return lines === undefined || lines.length !== was.length
    ? null
    : lines.map((line, index) => ({ line, was: was.at(index) ?? '' }));
}

/**
 * The deletions of a plan, one per sheet and direction, after every other change: a planner names rows by
 * where they are now. Null when a line does not hold what the plan says, for a miscounted row would take
 * somebody's data with it.
 */
export function deletedLines(
  operations: readonly PlannedOperation[],
  { sheets, cut }: WorkbookCells,
): DeletedLines | null {
  const found = new Map<string, { sheet: string; isRows: boolean; lines: Set<number | string> }>();
  const removed: RemovedLine[] = [];
  for (const operation of operations.filter(isDeletion)) {
    const sheet = sheetNamed(sheets, operation['sheet']);
    const lines = linesOf(operation);
    if (sheet === undefined || lines === null) {
      return null;
    }
    const isRows = operation['kind'] === 'delete_rows';
    const key = JSON.stringify([sheet.name, isRows]);
    const group = found.get(key) ?? { sheet: sheet.name, isRows, lines: new Set() };
    found.set(key, group);
    for (const { line, was } of lines) {
      const words = wordsOf(sheet, line);
      const isKnown =
        words.length === 0
          ? !cut && was.trim() === ''
          : words.some((word) => word.trim() === was.trim());
      if (!isKnown) {
        return null;
      }
      if (!group.lines.has(line)) {
        group.lines.add(line);
        removed.push({ line, words: words.join(', ') });
      }
    }
  }
  return {
    operations: [...found.values()].map(({ sheet, isRows, lines }) =>
      isRows
        ? { kind: 'delete_rows', sheet, rows: [...lines] }
        : { kind: 'delete_columns', sheet, columns: [...lines] },
    ),
    removed,
  };
}
