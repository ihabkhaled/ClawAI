import type { WorkbookCells, WorkbookSheet } from '../../chat-messages/types/workbook-cells.types';
import { TOTAL_OF_COLUMN } from '../constants/office-edit-plan.constants';
import type { PlannedOperation } from '../types/file-route.types';
import { placeOf, sheetNamed } from './workbook-cells.utility';

function sameSheet(sheets: readonly WorkbookSheet[], sheet: WorkbookSheet) {
  return ({ sheet: name }: PlannedOperation): boolean => sheetNamed(sheets, name) === sheet;
}

/**
 * The rows under the last one a total counts, down to the total, when each of them is empty or gets an
 * amount now: the last such row. A row that already held something was left out on purpose.
 */
function lastNewRow(
  sheet: WorkbookSheet,
  amounts: ReadonlySet<string>,
  { column, end, total }: { column: string; end: number; total: number },
): number {
  const filled = new Set(sheet.cells.map(({ ref }) => ref));
  let last = end;
  for (let row = end + 1; row < total; row += 1) {
    const ref = `${column}${String(row)}`;
    if (amounts.has(ref)) {
      last = row;
    } else if (filled.has(ref)) {
      return end;
    }
  }
  return last;
}

/** The formula with the new rows in it, or null when it counts them already or is no such total. */
function grown(
  ref: string,
  formula: string,
  sheet: WorkbookSheet,
  amounts: ReadonlySet<string>,
): string | null {
  const parts = TOTAL_OF_COLUMN.exec(formula)?.groups;
  const column = ref.replace(/\d+$/u, '');
  if (parts === undefined || parts['from'] !== column || parts['to'] !== column) {
    return null;
  }
  const end = Number(parts['end']);
  const last = lastNewRow(sheet, amounts, { column, end, total: placeOf(ref).row });
  return last === end
    ? null
    : `=${formula.replace(/^=/u, '').replace(/\d+(?=\)$)/u, String(last))}`;
}

/**
 * A new amount under the last one a total counts goes into that total, as Excel does it by itself. A
 * model often forgets it, and the sheet would show a sum that is wrong.
 */
export function withGrownTotals(
  operations: readonly PlannedOperation[],
  { sheets }: WorkbookCells,
): PlannedOperation[] {
  const planned = [...operations];
  for (const sheet of sheets) {
    const here = planned.filter(({ kind }) => kind === 'set_cell').filter(sameSheet(sheets, sheet));
    const written = new Set(here.map(({ cell }) => String(cell)));
    const amounts = new Set(
      here.filter(({ value }) => typeof value === 'number').map(({ cell }) => String(cell)),
    );
    for (const operation of here) {
      const { cell, formula, value } = operation;
      const text = [formula, value].find((entry) => typeof entry === 'string');
      const next = grown(String(cell), String(text ?? ''), sheet, amounts);
      if (next !== null) {
        const { value: _, ...rest } = operation;
        planned[planned.indexOf(operation)] = { ...rest, formula: next };
      }
    }
    for (const { ref, formula } of sheet.cells) {
      const next =
        formula === undefined || written.has(ref) ? null : grown(ref, formula, sheet, amounts);
      if (next !== null) {
        planned.push({ kind: 'set_cell', sheet: sheet.name, cell: ref, formula: next });
      }
    }
  }
  return planned;
}
