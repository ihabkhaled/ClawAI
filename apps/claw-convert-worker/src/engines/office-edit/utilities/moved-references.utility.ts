import { FileErrorCode } from '@claw/shared-types';

import {
  FORMULA_MAX_CHARS,
  FORMULA_REFERENCE,
  KEPT_IN_FORMULA,
  QUOTED_SHEET_WITH_QUOTE,
  SHEET_SPAN,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ROWS,
} from '../constants/office-edit.constants';
import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { CornerMove, OpOf, RemovedLines } from '../types/office-edit.types';
import { columnLetters, columnNumber } from './references.utility';

function unsupported(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
}

export function removedBy(
  op: OpOf<EditOpKind.DELETE_ROWS | EditOpKind.DELETE_COLUMNS>,
): RemovedLines {
  const isRows = op.kind === EditOpKind.DELETE_ROWS;
  const gone = new Set(isRows ? op.rows : op.columns.map(columnNumber));
  return { isRows, gone, lines: [...gone].sort((a, b) => a - b) };
}

/** The new number of a row or column that stays. */
export function moved(line: number, lines: readonly number[]): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((lines.at(middle) ?? 0) < line) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return line - low;
}

/** The number it had before: the other way round. */
export function unmoved(line: number, lines: readonly number[]): number {
  return lines.reduce((before, removed) => (removed <= before ? before + 1 : before), line);
}

/** What is left of a run of rows or columns, or null when all of it goes. The edge stays the edge. */
export function movedSpan(
  [from, to]: readonly [number, number],
  { isRows, lines, gone }: RemovedLines,
): [number, number] | null {
  const edge = isRows ? XLSX_MAX_ROWS : XLSX_MAX_COLUMNS;
  let [first, last] = [Math.min(from, to), Math.max(from, to)];
  const isToEdge = last >= edge;
  while (gone.has(first)) {
    first += 1;
  }
  while (gone.has(last)) {
    last -= 1;
  }
  return first > last ? null : [moved(first, lines), isToEdge ? edge : moved(last, lines)];
}

/** `$B$6` with another row or column; a `$` stays where it is. */
function corner(reference: string, change: CornerMove): string {
  const [, fixed = '', letters = '', held = '', digits = ''] =
    /^(\$?)([A-Z]*)(\$?)(\d*)$/u.exec(reference.toUpperCase()) ?? [];
  // `$2` is a whole row: its `$` belongs to the digits.
  const isRowFixed = held !== '' || (letters === '' && fixed !== '');
  const column = letters === '' ? null : change.column(columnNumber(letters), fixed !== '');
  const row = digits === '' ? null : change.row(Number(digits), isRowFixed);
  const isInside =
    (column === null || (column >= 1 && column <= XLSX_MAX_COLUMNS)) &&
    (row === null || (row >= 1 && row <= XLSX_MAX_ROWS));
  if (!isInside) {
    throw unsupported();
  }
  return `${fixed}${column === null ? '' : columnLetters(column)}${held}${row === null ? '' : String(row)}`;
}

/** Hands every reference of a formula over, and leaves texts and table names in it alone. */
function eachReference(
  formula: string,
  change: (from: string, to: string | undefined, sheet: string | undefined) => string,
): string {
  // What cannot be read for certain is not guessed: the total would silently count other cells.
  if (
    formula.length > FORMULA_MAX_CHARS ||
    SHEET_SPAN.test(formula) ||
    QUOTED_SHEET_WITH_QUOTE.test(formula)
  ) {
    throw unsupported();
  }
  // A copy that also finds `b2:b9`, as some programs write it.
  // oxlint-disable-next-line security/detect-non-literal-regexp
  const reference = new RegExp(FORMULA_REFERENCE.source, 'giu');
  return formula
    .split(KEPT_IN_FORMULA)
    .map((piece, index) =>
      index % 2 === 1
        ? piece
        : piece.replaceAll(
            reference,
            (
              whole: string,
              quoted: string | undefined,
              plain: string | undefined,
              from: string,
              to: string | undefined,
            ) => {
              const cells = to === undefined ? from : `${from}:${to}`;
              const before = whole.slice(0, whole.length - cells.length);
              return `${before}${change(from, to, quoted?.replaceAll("''", "'") ?? plain)}`;
            },
          ),
    )
    .join('');
}

/** A formula as it reads that many cells further on: how a shared formula is meant. */
export function carried(formula: string, by: { columns: number; rows: number }): string {
  const change: CornerMove = {
    column: (column, isFixed) => (isFixed ? column : column + by.columns),
    row: (row, isFixed) => (isFixed ? row : row + by.rows),
  };
  return eachReference(formula, (from, to) =>
    [from, ...(to === undefined ? [] : [to])].map((part) => corner(part, change)).join(':'),
  );
}

/**
 * A formula after rows or columns of `sheet` are deleted. `own` is the sheet it stands on, '' for none. A
 * formula that would be left without its cell is refused: Excel would show #REF! there.
 */
export function movedFormula(
  formula: string,
  { sheet, own, removed }: { sheet: string; own: string; removed: RemovedLines },
): string {
  return eachReference(formula, (from, to, named) => {
    const cells = to === undefined ? from : `${from}:${to}`;
    if ((named ?? own).toLowerCase() !== sheet.toLowerCase()) {
      return cells;
    }
    const parts = [from, to ?? from].map((part) =>
      part
        .replaceAll('$', '')
        .replace(removed.isRows ? /^[A-Z]*/iu : /\d*$/u, '')
        .toUpperCase(),
    );
    const [start = '', end = ''] = parts;
    if (start === '' || end === '') {
      // `B:C` has no rows, `2:9` no columns.
      return cells;
    }
    const numbers: [number, number] = removed.isRows
      ? [Number(start), Number(end)]
      : [columnNumber(start), columnNumber(end)];
    const span = movedSpan(numbers, removed);
    if (span === null) {
      throw unsupported();
    }
    const isTurned = numbers[0] > numbers[1];
    const [first, last] = isTurned ? [span[1], span[0]] : span;
    const place = (part: string, line: number): string =>
      corner(part, {
        column: (column) => (removed.isRows ? column : line),
        row: (row) => (removed.isRows ? line : row),
      });
    return to === undefined ? place(from, first) : `${place(from, first)}:${place(to, last)}`;
  });
}

/** `A2:C9 E2` after the deletion; '' when nothing of it is left. */
export function movedAreas(areas: string, removed: RemovedLines): string {
  return areas
    .split(/\s+/u)
    .filter((area) => area !== '')
    .flatMap((area) => {
      try {
        return [movedFormula(area, { sheet: '', own: '', removed })];
      } catch (error: unknown) {
        if (error instanceof OfficeEditError) {
          return [];
        }
        throw error;
      }
    })
    .join(' ');
}
