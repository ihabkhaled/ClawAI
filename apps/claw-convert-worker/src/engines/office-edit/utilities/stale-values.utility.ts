import type { Document, Element } from '@xmldom/xmldom';

import {
  CONTENT_TYPES_PART,
  FORMULA_MAX_CHARS,
  FORMULA_REFERENCE,
  MAX_KEPT_REFERENCES,
  MAX_SEARCH_STEPS,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ROWS,
} from '../constants/office-edit.constants';
import { calculateResults } from '../calculate/calculate.utility';
import type { CalculationLimits, PlaceBefore, Scalar } from '../calculate/calculate.types';
import { FormulaError } from '../calculate/operands';
import { parseFormula } from '../calculate/parse-formula.utility';
import { EditOpKind } from '../enums/office-edit.enum';
import type {
  ChangedCells,
  EditOp,
  FormulaReads,
  FoundFormula,
  OfficePackage,
  SheetArea,
  SheetRows,
  StoredFormula,
} from '../types/office-edit.types';
import { removedBy, unmoved } from './moved-references.utility';
import { areaOf, columnNumber, holds } from './references.utility';
import { pickSheet, sheetsOf } from './sheet-list.utility';
import {
  children,
  createLike,
  elements,
  parseXml,
  readPart,
  rootOf,
  setText,
  writePart,
} from './xml.utility';

/** `B2:C9`, `B:C` or `2:9`; what is missing reaches to the edge of the sheet. */
function areaRead(from: string, to: string): SheetArea {
  const [first, last] = [from, to].map((corner) => {
    const [, letters = '', digits = ''] = /^([A-Z]*)(\d*)$/u.exec(corner.replaceAll('$', '')) ?? [];
    return { column: columnNumber(letters), row: Number(digits) };
  }) as [{ column: number; row: number }, { column: number; row: number }];
  return {
    left: Math.min(first.column, last.column) || 1,
    right: Math.max(first.column, last.column) || XLSX_MAX_COLUMNS,
    top: Math.min(first.row, last.row) || 1,
    bottom: Math.max(first.row, last.row) || XLSX_MAX_ROWS,
  };
}

/** The cells a formula reads, or null when that cannot be told (a name, a table, OFFSET). */
function readsOf(formula: string, ownSheet: string): FormulaReads {
  const isLong = formula.length > FORMULA_MAX_CHARS;
  // SUMIF(A1:A9,"tea",B1) reads down to B9 without naming it.
  if (isLong || (/\b(?:SUM|AVERAGE)IF\(/iu.test(formula) && parseFormula(formula)?.isUneven)) {
    return null;
  }
  const reads: NonNullable<FormulaReads> = [];
  const rest = formula
    .replaceAll(/"[^"]*"/gu, ' ')
    .replaceAll(
      FORMULA_REFERENCE,
      (_, quoted: string | undefined, plain: string | undefined, from: string, to = from) => {
        const sheet = quoted?.replaceAll("''", "'") ?? plain ?? ownSheet;
        reads.push({ sheet: sheet.toLowerCase(), area: areaRead(from, to) });
        return ' ';
      },
    )
    .replaceAll(/\b(?!OFFSET|INDIRECT)[A-Z][A-Z\d.]*\(|\b(?:TRUE|FALSE)\b/gu, ' ');
  // `Jan:Dec!` runs over several sheets.
  const isPlain = !/[\p{L}#![\]]/u.test(rest) && !reads.some(({ sheet }) => sheet.includes(':'));
  return isPlain ? reads : null;
}

/** `room` is how many references may still be kept; past it a formula counts as reading anything. */
function formulasOf(
  document: Document,
  sheet: string,
  room: { references: number },
): FoundFormula[] {
  const shared = new Map<string, { reads: FormulaReads; fills: SheetArea }>();
  return elements(document, 'f').map((node) => {
    const cell = node.parentNode as Element;
    const type = node.getAttribute('t') ?? '';
    const own = areaOf(cell.getAttribute('r') ?? '');
    const text = node.textContent ?? '';
    const index = node.getAttribute('si') ?? '';
    let reads = text === '' || room.references <= 0 ? null : readsOf(text, sheet);
    let moved = { columns: 0, rows: 0 };
    room.references -= reads?.length ?? 0;
    if (type === 'shared' && text !== '') {
      shared.set(index, { reads, fills: own });
    } else if (type === 'shared') {
      // It keeps its text in the first cell only: the others read as far from there.
      const first = shared.get(index);
      reads = first?.reads ?? null;
      if (first !== undefined) {
        moved = { columns: own.left - first.fills.left, rows: own.top - first.fills.top };
      }
    }
    const isWide = ['array', 'dataTable'].includes(type) && node.hasAttribute('ref');
    const fills = isWide ? areaOf(node.getAttribute('ref') ?? '') : own;
    return { cell, sheet, fills, reads, moved };
  });
}

function mark(changed: ChangedCells, sheet: string, area: SheetArea): void {
  const columns = changed.get(sheet) ?? new Map<number, { top: number; bottom: number }>();
  changed.set(sheet, columns);
  for (let column = area.left; column <= area.right; column += 1) {
    const { top, bottom } = columns.get(column) ?? area;
    columns.set(column, {
      top: Math.min(top, area.top),
      bottom: Math.max(bottom, area.bottom),
    });
  }
}

/** Whether a changed cell lies in the area. Looks at the shorter list: its columns or the changed ones. */
function isTouched(
  area: SheetArea,
  columns: ReadonlyMap<number, { top: number; bottom: number }>,
  count: (steps: number) => void,
): boolean {
  const isHit = (rows: { top: number; bottom: number } | undefined): boolean =>
    rows !== undefined && rows.top <= area.bottom && rows.bottom >= area.top;
  if (area.right - area.left < columns.size) {
    count(area.right - area.left + 1);
    for (let column = area.left; column <= area.right; column += 1) {
      if (isHit(columns.get(column))) {
        return true;
      }
    }
    return false;
  }
  count(columns.size);
  for (const [column, rows] of columns) {
    if (column >= area.left && column <= area.right && isHit(rows)) {
      return true;
    }
  }
  return false;
}

function readsChanged(
  { reads, moved }: StoredFormula,
  changed: ChangedCells,
  count: (steps: number) => void,
): boolean {
  if (reads === null) {
    return true;
  }
  return reads.some(({ sheet, area }) => {
    count(1);
    const columns = changed.get(sheet);
    // A `$` keeps its place, so both the old and the moved place count.
    const read = {
      left: area.left + Math.min(moved.columns, 0),
      right: area.right + Math.max(moved.columns, 0),
      top: area.top + Math.min(moved.rows, 0),
      bottom: area.bottom + Math.max(moved.rows, 0),
    };
    return columns !== undefined && isTouched(read, columns, count);
  });
}

/** The formulas whose stored result may be wrong now, and those that read them in turn. */
function staleAmong(formulas: readonly FoundFormula[], changed: ChangedCells): FoundFormula[] {
  // invariant(math): each round follows a chain written backwards one step further; the rest counts as stale
  const maxRounds = 50;
  const stale: FoundFormula[] = [];
  let steps = 0;
  const count = (more: number): void => {
    steps += more;
  };
  /** True while the formula still holds a good result; a stale one is moved to `stale`. */
  const isStillGood = (formula: FoundFormula): boolean => {
    if (steps < MAX_SEARCH_STEPS && !readsChanged(formula, changed, count)) {
      return true;
    }
    if (steps < MAX_SEARCH_STEPS) {
      count(formula.fills.right - formula.fills.left + 1);
      mark(changed, formula.sheet, formula.fills);
    }
    stale.push(formula);
    return false;
  };
  let open = formulas;
  for (let round = 0; round < maxRounds; round += 1) {
    const before = open.length;
    open = open.filter(isStillGood);
    if (open.length === before) {
      return stale;
    }
  }
  return [...stale, ...open];
}

function changedBy(pack: OfficePackage, planned: readonly EditOp[]): ChangedCells {
  const changed: ChangedCells = new Map();
  for (const op of planned) {
    if (op.kind === EditOpKind.SET_CELL) {
      mark(changed, pickSheet(pack, op.sheet).name.toLowerCase(), areaOf(op.cell));
    } else if (op.kind === EditOpKind.APPEND_ROWS) {
      const right = Math.max(...op.rows.map((row) => row.length));
      const area = { left: 1, right, top: 1, bottom: XLSX_MAX_ROWS };
      mark(changed, pickSheet(pack, op.sheet).name.toLowerCase(), area);
    } else if (op.kind === EditOpKind.DELETE_ROWS || op.kind === EditOpKind.DELETE_COLUMNS) {
      const area = { left: 1, right: XLSX_MAX_COLUMNS, top: 1, bottom: XLSX_MAX_ROWS };
      mark(changed, pickSheet(pack, op.sheet).name.toLowerCase(), area);
    }
  }
  return changed;
}

/** Where a cell of the edited workbook stood before rows or columns above or left of it were deleted. */
function placeBefore(pack: OfficePackage, planned: readonly EditOp[]): PlaceBefore {
  const deleted = planned
    .flatMap((op) =>
      op.kind === EditOpKind.DELETE_ROWS || op.kind === EditOpKind.DELETE_COLUMNS
        ? [{ sheet: pickSheet(pack, op.sheet).name.toLowerCase(), removed: removedBy(op) }]
        : [],
    )
    .reverse();
  return ({ sheet, column, row }) => {
    const place = { column, row };
    for (const { removed } of deleted.filter((entry) => entry.sheet === sheet)) {
      if (removed.isRows) {
        place.row = unmoved(place.row, removed.lines);
      } else {
        place.column = unmoved(place.column, removed.lines);
      }
    }
    return place;
  };
}

/** Takes the saved result out. */
function empty(cell: Element): void {
  for (const value of children(cell, 'v')) {
    cell.removeChild(value);
  }
  cell.removeAttribute('t');
  // Points to a picture or a list that stood for the old result.
  cell.removeAttribute('vm');
}

function save(cell: Element, result: Scalar): void {
  empty(cell);
  const value = createLike(cell, 'v');
  if (typeof result === 'number') {
    setText(value, String(result));
  } else if (result instanceof FormulaError) {
    cell.setAttribute('t', 'e');
    setText(value, result.code);
  } else {
    const isText = typeof result === 'string';
    cell.setAttribute('t', isText ? 'str' : 'b');
    setText(value, isText ? result : String(Number(result)));
  }
  const formula = children(cell, 'f')[0];
  cell.insertBefore(value, formula?.nextSibling ?? null);
}

/** The cells of each row, looked up once: a sheet may hold thousands of formulas that fill several. */
function cellsByRow(document: Document): SheetRows {
  const rows: SheetRows = new Map();
  for (const cell of elements(document, 'c')) {
    const { left, top } = areaOf(cell.getAttribute('r') ?? '');
    const row = rows.get(top) ?? [];
    row.push({ column: left, cell });
    rows.set(top, row);
  }
  return rows;
}

/** Empties each cell once, however many formulas claim to fill it. */
function emptyFilled(fills: SheetArea, rows: SheetRows): void {
  const isShort = fills.bottom - fills.top < rows.size;
  const found = isShort
    ? Array.from({ length: fills.bottom - fills.top + 1 }, (_, index) => fills.top + index)
    : [...rows.keys()].filter((row) => row >= fills.top && row <= fills.bottom);
  for (const row of found) {
    const left: { column: number; cell: Element }[] = [];
    for (const place of rows.get(row) ?? []) {
      if (holds(fills, place.column, row)) {
        empty(place.cell);
      } else {
        left.push(place);
      }
    }
    if (left.length > 0) {
      rows.set(row, left);
    } else {
      rows.delete(row);
    }
  }
}

/** Excel rebuilds its calculation chain; a stale one makes it "repair" the file. */
function dropCalculationChain(pack: OfficePackage): void {
  if (!pack.delete('xl/calcChain.xml')) {
    return;
  }
  for (const [name, attribute] of [
    [CONTENT_TYPES_PART, 'PartName'],
    ['xl/_rels/workbook.xml.rels', 'Target'],
  ] as const) {
    const document = readPart(pack, name);
    for (const node of elements(document, '*')) {
      if (node.getAttribute(attribute)?.endsWith('calcChain.xml')) {
        node.parentNode?.removeChild(node);
      }
    }
    writePart(pack, name, document);
  }
}

/** `isVouchedFor`: the results the file came with were right, so those that are left still are. */
function askForRecalculation(pack: OfficePackage, isVouchedFor: boolean): void {
  const workbook = readPart(pack, 'xl/workbook.xml');
  const root = rootOf(workbook);
  let calculation = children(root, 'calcPr')[0];
  if (calculation === undefined) {
    calculation = createLike(root, 'calcPr');
    // Schema order: right after these.
    const before = ['definedNames', 'externalReferences', 'functionGroups', 'sheets'];
    const last = before.flatMap((name) => children(root, name))[0];
    root.insertBefore(calculation, last?.nextSibling ?? null);
  }
  calculation.setAttribute('fullCalcOnLoad', '1');
  if (isVouchedFor) {
    // Tells the next edit apart from a library that saves a 0 in every formula.
    calculation.setAttribute('calcCompleted', '0');
  }
  writePart(pack, 'xl/workbook.xml', workbook);
}

/**
 * After all edits of a workbook. A formula keeps its last result in the file, and phones, previews and our
 * own converters show that without working it out. The results that may have changed are worked out again
 * (`calculate/`); where that is not certain they are taken out, for an empty total is better than a wrong
 * one. Excel and LibreOffice work everything out again when they open the file.
 */
export function settleFormulas(
  pack: OfficePackage,
  planned: readonly EditOp[],
  original: OfficePackage,
  limits: CalculationLimits,
): void {
  const isTextChanged = planned.some((op) => op.kind === EditOpKind.REPLACE_TEXT);
  const changed = changedBy(pack, planned);
  if (!isTextChanged && changed.size === 0) {
    return;
  }
  const room = { references: MAX_KEPT_REFERENCES };
  const documents = sheetsOf(pack)
    .filter(({ part }) => /[<:]f[\s/>]/u.test(pack.get(part)?.toString('utf8') ?? ''))
    .map(({ name, part }) => {
      const document = parseXml(pack.get(part) ?? Buffer.alloc(0));
      return { part, document, formulas: formulasOf(document, name.toLowerCase(), room) };
    });
  const formulas = documents.flatMap((sheet) => sheet.formulas);
  const stale = new Set(
    isTextChanged
      ? formulas.filter(({ reads }) => reads === null || reads.length > 0)
      : staleAmong(formulas, changed),
  );
  const { results, isTrusted } = calculateResults(original, pack, formulas, stale, {
    limits,
    placeBefore: placeBefore(pack, planned),
  });
  for (const sheet of documents) {
    const wrong = sheet.formulas.filter((formula) => stale.has(formula) || results.has(formula));
    let rows: SheetRows | undefined;
    for (const formula of wrong) {
      const { cell, fills } = formula;
      const result = results.get(formula);
      if (result === undefined) {
        empty(cell);
        if (fills.left !== fills.right || fills.top !== fills.bottom) {
          rows ??= cellsByRow(sheet.document);
          emptyFilled(fills, rows);
        }
      } else {
        save(formula.cell, result);
      }
    }
    if (wrong.length > 0) {
      writePart(pack, sheet.part, sheet.document);
    }
  }
  dropCalculationChain(pack);
  askForRecalculation(pack, isTrusted);
}
