import { XLSX_MAX_COLUMNS, XLSX_MAX_ROWS } from '../constants/office-edit.constants';
import { holds } from '../utilities/references.utility';
import { MAX_HELD_VALUES, SAVED_AGREEMENT } from './calculate.constants';
import type {
  AreaNode,
  CalculatorOptions,
  FormulaCell,
  FormulaPlan,
  FoundCell,
  OpenFormula,
  Outcome,
  Run,
  Scalar,
  Workbook,
} from './calculate.types';
import { resultOf } from './evaluate.utility';
import { OutOfBudget, Reference, Unknowable } from './operands';
import { agrees, unknowable } from './values.utility';
import { entriesIn, isFormula, touches } from './workbook-cells.utility';

function referenceOf(node: AreaNode, ownSheet: string, columns: number, rows: number): Reference {
  const corners = [node.from, node.to].map((corner) => ({
    column: corner.column + (corner.isColumnFixed ? 0 : columns),
    row: corner.row + (corner.isRowFixed ? 0 : rows),
  }));
  const across = corners.map(({ column }) => column);
  const down = corners.map(({ row }) => row);
  const area = {
    left: Math.min(...across),
    right: Math.max(...across),
    top: Math.min(...down),
    bottom: Math.max(...down),
  };
  // Filled down past the edge, a reference comes back in on the other side.
  const isInside =
    area.left >= 1 &&
    area.top >= 1 &&
    area.right <= XLSX_MAX_COLUMNS &&
    area.bottom <= XLSX_MAX_ROWS;
  return isInside ? new Reference(node.sheet ?? ownSheet, area) : unknowable();
}

function orUndefined<Value>(work: () => Value): Value | undefined {
  try {
    return work();
  } catch (error: unknown) {
    if (error instanceof Unknowable) {
      return undefined;
    }
    throw error;
  }
}

/**
 * Works out formulas of one workbook, each after the ones it reads, without recursion from cell to cell:
 * a running total can be fifty thousand formulas deep. A cell that is asked for while it is still open is
 * part of a circle and has no result.
 */
export class Calculator {
  private readonly outcomes = new Map<FormulaCell, Outcome>();
  private readonly open = new Set<FormulaCell>();

  constructor(
    private readonly book: Workbook,
    private readonly options: CalculatorOptions,
  ) {}

  outcomeOf(cell: FormulaCell): Outcome {
    const stack = this.outcomes.has(cell) ? [] : [this.start(cell)];
    for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
      const next = this.nextSource(top);
      if (next === null) {
        this.outcomes.set(top.cell, this.settled(top));
        this.open.delete(top.cell);
        stack.pop();
      } else {
        top.waitsFor = next;
        stack.push(this.start(next));
      }
    }
    return this.outcomes.get(cell) ?? { value: undefined, isSteady: false, isContradicted: false };
  }

  private start(cell: FormulaCell): OpenFormula {
    if (this.open.size + this.outcomes.size >= this.options.maxFormulas) {
      throw new OutOfBudget();
    }
    this.open.add(cell);
    const plan = orUndefined(() => this.planOf(cell)) ?? null;
    return {
      cell,
      plan,
      sources: this.sourcesOf(cell, plan),
      waitsFor: null,
      isSteady: plan !== null && !plan.formula.isVolatile,
    };
  }

  /** The next formula it reads that is not worked out yet. */
  private nextSource(formula: OpenFormula): FormulaCell | null {
    let source = formula.waitsFor;
    formula.waitsFor = null;
    for (;;) {
      if (source !== null) {
        const known = this.outcomes.get(source);
        if (known === undefined && !this.open.has(source)) {
          return source;
        }
        formula.isSteady &&= known?.isSteady === true;
      }
      const { done, value } = formula.sources.next() as IteratorResult<FormulaCell, undefined>;
      if (done === true) {
        return null;
      }
      source = value;
    }
  }

  private planOf(cell: FormulaCell): FormulaPlan {
    const { sheet, column, row, type, sharedIndex } = cell;
    const isShared = type === 'shared';
    const first = isShared ? this.book.sheet(sheet)?.shared.get(sharedIndex) : cell;
    if (!first || (first !== cell && !(first.fills && holds(first.fills, column, row)))) {
      return unknowable();
    }
    const formula = this.book.parsed(first.text) ?? unknowable();
    const [columns, rows] = [column - first.column, row - first.row];
    const named = [...new Set(formula.names)].map((name) => this.book.named(name) ?? unknowable());
    const plan = { formula, areas: [formula, ...named].map(({ areas }) => areas), columns, rows };
    for (const reference of this.referencesOf(cell, plan)) {
      if (this.book.sheet(reference.sheet) === null) {
        unknowable();
      }
    }
    return plan;
  }

  /** One at a time: a chain keeps every formula open, and each may name thousands of areas. */
  private *referencesOf(cell: FormulaCell, plan: FormulaPlan): Generator<Reference> {
    for (const areas of plan.areas) {
      for (const area of areas) {
        this.book.budget.tick(1);
        yield referenceOf(area, cell.sheet, plan.columns, plan.rows);
      }
    }
  }

  private *sourcesOf(
    cell: FormulaCell,
    plan: FormulaPlan | null,
  ): Generator<FormulaCell, undefined> {
    for (const reference of plan === null ? [] : this.referencesOf(cell, plan)) {
      const cells = this.book.sheet(reference.sheet) ?? unknowable();
      yield* this.spillsIn(reference);
      for (const { entry } of entriesIn(cells, reference.area, this.book.budget.tick)) {
        if (isFormula(entry)) {
          yield entry;
        }
      }
    }
    return undefined;
  }

  /** The formulas elsewhere that fill cells of this area. */
  private spillsIn({ sheet, area }: Reference): FormulaCell[] {
    const spills = this.book.sheet(sheet)?.spills ?? [];
    this.book.budget.tick(spills.length);
    return spills.filter(({ fills }) => fills !== null && touches(fills, area));
  }

  private settled({ cell, plan, isSteady }: OpenFormula): Outcome {
    const isPlain = cell.type === '' || cell.type === 'shared';
    const own = plan !== null && isPlain ? orUndefined(() => this.worked(cell, plan)) : undefined;
    const isSaved = this.book.isTrusted && cell.stored !== undefined && !this.options.isStale(cell);
    const isContradicted =
      isSaved && own !== undefined && !agrees(own, cell.stored ?? null, SAVED_AGREEMENT);
    if (own === undefined) {
      const value = isSaved && isSteady ? cell.stored : undefined;
      return { value, isSteady, isContradicted };
    }
    const isDoubtful = isContradicted || (!isSaved && this.options.isRefuted(cell));
    return { value: isDoubtful ? undefined : own, isSteady, isContradicted };
  }

  private worked(cell: FormulaCell, plan: FormulaPlan): Scalar {
    let held = 0;
    const run: Run = {
      arithmetic: this.options.arithmetic,
      tick: this.book.budget.tick,
      areaOf: (node) => referenceOf(node, cell.sheet, plan.columns, plan.rows),
      named: (name) => this.book.named(name)?.root ?? unknowable(),
      cellsIn: (reference) => this.cellsIn(reference),
      hold: (values) => {
        held += values;
        if (held > MAX_HELD_VALUES) {
          unknowable();
        }
      },
    };
    const result = resultOf(plan.formula.root, run);
    // One long text in a column of formulas would be written into every row.
    if (typeof result === 'string' && !this.book.budget.canRead(result.length)) {
      throw new OutOfBudget();
    }
    return result;
  }

  private *cellsIn(reference: Reference): Generator<FoundCell> {
    const known = (cell: FormulaCell): Scalar => {
      const value = this.outcomes.get(cell)?.value;
      return value === undefined ? unknowable() : value;
    };
    for (const spill of this.spillsIn(reference)) {
      known(spill);
    }
    const cells = this.book.sheet(reference.sheet) ?? unknowable();
    const { tick } = this.book.budget;
    for (const { column, row, entry } of entriesIn(cells, reference.area, tick)) {
      yield { column, row, value: isFormula(entry) ? known(entry) : entry };
    }
  }
}
