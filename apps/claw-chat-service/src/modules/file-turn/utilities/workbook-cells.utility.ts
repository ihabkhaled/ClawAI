import {
  XLSX_BEFORE_A,
  XLSX_COLUMN_LETTERS,
} from '../../chat-messages/constants/workbook-cells.constants';
import type { WorkbookCells, WorkbookSheet } from '../../chat-messages/types/workbook-cells.types';

/**
 * A workbook as a planner reads it: each cell with its address and the first free places, so nothing
 * has to be counted. Whole rows only; what does not fit is said.
 */
export function workbookText({ sheets, cut }: WorkbookCells, maxChars: number): string {
  const lines: string[] = [];
  let room = maxChars;
  for (const sheet of sheets) {
    for (const line of [heading(sheet, cut), ...rowLines(sheet)]) {
      room -= line.length + 1;
      if (room < 0) {
        return [...lines, '[The workbook is longer than this]'].join('\n');
      }
      lines.push(line);
    }
  }
  return [...lines, ...(cut ? ['[The workbook is longer than this]'] : [])].join('\n');
}

/**
 * Does the plan know what stands in each cell it writes? A model that miscounts would put a value over
 * another one, and nobody would see it.
 */
export function knowsItsCells(
  operations: readonly Record<string, unknown>[],
  { sheets, cut }: WorkbookCells,
): boolean {
  return operations
    .filter(({ kind }) => kind === 'set_cell')
    .every(({ sheet: name, cell: ref, was }) => {
      const sheet = sheetNamed(sheets, name);
      const cell = sheet?.cells.find((candidate) => candidate.ref === ref);
      if (sheet === undefined || cell === undefined) {
        return sheet !== undefined && !cut && isBlank(was);
      }
      const known = String(was ?? '').trim();
      return (
        known === cell.value.trim() || (cell.formula !== undefined && known === `=${cell.formula}`)
      );
    });
}

/**
 * An amount alone in an empty row, with nothing in the column that names the rows: what a model does
 * when it is asked to change something the sheet does not hold. A cell the person named is their own.
 */
export function hasLooseAmount(
  operations: readonly Record<string, unknown>[],
  { sheets }: WorkbookCells,
  request: string,
): boolean {
  const written = operations.filter(({ kind }) => kind === 'set_cell');
  return written.some(({ sheet: name, cell: ref, value }) => {
    const sheet = sheetNamed(sheets, name);
    if (typeof value !== 'number' || typeof ref !== 'string' || sheet === undefined) {
      return false;
    }
    const { row } = placeOf(ref);
    const filled = sheet.cells.map((cell) => placeOf(cell.ref));
    const first = Math.min(...filled.map(({ column }) => column));
    const isNamed = written.some((other) => {
      const place = placeOf(String(other['cell']));
      return other['sheet'] === name && place.row === row && place.column <= first;
    });
    const isEmptyRow = filled.length > 0 && filled.every((place) => place.row !== row);
    return isEmptyRow && !isNamed && !request.toUpperCase().includes(ref);
  });
}

function sheetNamed(sheets: readonly WorkbookSheet[], name: unknown): WorkbookSheet | undefined {
  return typeof name === 'string'
    ? sheets.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())
    : sheets[0];
}

function isBlank(was: unknown): boolean {
  return was === undefined || was === null || was === '';
}

function heading({ name, cells }: WorkbookSheet, cut: boolean): string {
  const places = cells.map(({ ref }) => placeOf(ref));
  const right = places.reduce((most, { column }) => Math.max(most, column), 0);
  const bottom = places.reduce((most, { row }) => Math.max(most, row), 0);
  const free = `first free column: ${lettersOf(right + 1)}, first free row: ${String(bottom + 1)}`;
  return `# Sheet ${JSON.stringify(name)}${cut ? '' : ` (${free})`}`;
}

function rowLines({ cells }: WorkbookSheet): string[] {
  const rows = new Map<number, string[]>();
  for (const { ref, value, formula } of cells) {
    const { row } = placeOf(ref);
    const shown = `${ref}=${JSON.stringify(value)}${formula === undefined ? '' : ` (formula =${formula})`}`;
    rows.set(row, [...(rows.get(row) ?? []), shown]);
  }
  return [...rows.values()].map((shown) => shown.join(' | '));
}

function placeOf(ref: string): { column: number; row: number } {
  const letters = ref.replace(/\d+$/u, '');
  const column = [...letters].reduce(
    (sum, letter) => sum * XLSX_COLUMN_LETTERS + (letter.charCodeAt(0) - XLSX_BEFORE_A),
    0,
  );
  return { column, row: Number(ref.slice(letters.length)) };
}

function lettersOf(column: number): string {
  let rest = column;
  let letters = '';
  while (rest > 0) {
    letters = `${String.fromCharCode(XLSX_BEFORE_A + 1 + ((rest - 1) % XLSX_COLUMN_LETTERS))}${letters}`;
    rest = Math.floor((rest - 1) / XLSX_COLUMN_LETTERS);
  }
  return letters;
}
