import type { Element } from '@xmldom/xmldom';

import type { FoundFormula, OfficePackage } from '../types/office-edit.types';
import { areaOf } from '../utilities/references.utility';
import { AGREEMENT, DIGITS } from './calculate.constants';
import { Arithmetic } from './calculate.enum';
import type { CalculationLimits, FormulaCell, PlaceBefore, Scalar } from './calculate.types';
import { Calculator } from './calculator.utility';
import { OutOfBudget } from './operands';
import { agrees } from './values.utility';
import { budgetOf, formulaReader, openWorkbook, sheetReader } from './workbook.utility';
import { formulaAt } from './workbook-cells.utility';

function placeOf(cell: Element): { column: number; row: number } {
  const { left, top } = areaOf(cell.getAttribute('r') ?? '');
  return { column: left, row: top };
}

function keyOf({ sheet, column, row }: Pick<FormulaCell, 'sheet' | 'column' | 'row'>): string {
  return `${sheet}!${String(column)}:${String(row)}`;
}

/** Excel shows 15 digits: `0.1+0.2` is 0.3, not 0.30000000000000004. */
function shown(value: Scalar): Scalar {
  return typeof value === 'number' ? Number(value.toPrecision(DIGITS)) : value;
}

/**
 * The results of the formulas an edit may have changed, and of those saved without one: only what Excel
 * would give for certain. Each is worked out in both kinds of arithmetic, and where the file brought
 * results of its own, our way of working must give those for the workbook before the edit. A formula that
 * is missing in the answer has no result we can stand for.
 */
export function calculateResults(
  before: OfficePackage,
  after: OfficePackage,
  formulas: readonly FoundFormula[],
  stale: ReadonlySet<FoundFormula>,
  { limits, placeBefore }: { limits: CalculationLimits; placeBefore: PlaceBefore },
): { results: Map<FoundFormula, Scalar>; isTrusted: boolean } {
  const results = new Map<FoundFormula, Scalar>();
  const budget = budgetOf(limits);
  const read = sheetReader(budget);
  const parsed = formulaReader(budget);
  const old = openWorkbook(before, budget, read, parsed);
  const book = openWorkbook(after, budget, read, parsed);
  if (!book.isUsual) {
    return { results, isTrusted: book.isTrusted };
  }
  const changed = new Set([...stale].map(({ cell, sheet }) => keyOf({ sheet, ...placeOf(cell) })));
  const maxFormulas = limits.maxCalculatedFormulas;
  const check = new Calculator(old, {
    arithmetic: Arithmetic.PLAIN,
    maxFormulas,
    isStale: () => false,
    isRefuted: () => false,
  });
  const isRefuted = (formula: FormulaCell): boolean => {
    const { column, row } = placeBefore(formula);
    const cell = old.isTrusted ? formulaAt(old.sheet(formula.sheet), column, row) : undefined;
    return cell !== undefined && check.outcomeOf(cell).isContradicted;
  };
  const isStale = (cell: FormulaCell): boolean => changed.has(keyOf(cell));
  const [plain, cleaned] = [Arithmetic.PLAIN, Arithmetic.CLEANED].map(
    (arithmetic) => new Calculator(book, { arithmetic, maxFormulas, isStale, isRefuted }),
  );
  try {
    for (const formula of formulas) {
      const { column, row } = placeOf(formula.cell);
      const cell = formulaAt(book.sheet(formula.sheet), column, row);
      const isWanted = stale.has(formula) || !book.isTrusted || cell?.stored === undefined;
      const value = cell && isWanted ? plain?.outcomeOf(cell).value : undefined;
      const other = cell && value !== undefined ? cleaned?.outcomeOf(cell).value : undefined;
      if (value !== undefined && other !== undefined && agrees(value, other, AGREEMENT)) {
        results.set(formula, shown(value));
      }
    }
  } catch (error: unknown) {
    // The limits of an admin are used up: what is there is right, the rest keeps no result.
    if (!(error instanceof OutOfBudget)) {
      throw error;
    }
  }
  return { results, isTrusted: book.isTrusted };
}
