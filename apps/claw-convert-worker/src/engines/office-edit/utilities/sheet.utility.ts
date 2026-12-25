/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import { FileErrorCode } from '@claw/shared-types';
import type { Document, Element } from '@xmldom/xmldom';

import {
  FORMULA_MAX_CHARS,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ROWS,
} from '../constants/office-edit.constants';
import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { CellValue, OfficePackage, OpOf, SheetRef } from '../types/office-edit.types';
import { cellReader } from './cell-look.utility';
import { safeFormula } from './formula.utility';
import { areaOf, columnLetters, columnNumber, columnOf, holds } from './references.utility';
import { relationshipsOf } from './relationships.utility';
import { pickSheet } from './sheet-list.utility';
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

function unsupported(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
}

function rowNumber(row: Element): number {
  const value = Number(row.getAttribute('r'));
  if (!Number.isInteger(value) || value < 1) {
    throw unsupported();
  }
  return value;
}

function sheetDataOf(document: Document): Element {
  const data = elements(document, 'sheetData')[0];
  if (data === undefined) {
    throw unsupported();
  }
  return data;
}

/** Writes one value into a cell and keeps its style. */
function fillCell(cell: Element, value: CellValue | undefined, formula: string | undefined): void {
  const old = children(cell, 'f')[0];
  // Other cells borrow a shared or array formula from this one.
  if (old !== undefined && (old.getAttribute('ref') || old.getAttribute('t') === 'array')) {
    throw unsupported();
  }
  while (cell.firstChild) {
    cell.removeChild(cell.firstChild);
  }
  cell.removeAttribute('t');
  if (formula !== undefined) {
    const node = createLike(cell, 'f');
    setText(node, safeFormula(formula));
    cell.appendChild(node);
    return;
  }
  // Text is always an inline string, so "=cmd" typed as a value can never become a formula.
  if (typeof value === 'string') {
    cell.setAttribute('t', 'inlineStr');
    const holder = createLike(cell, 'is');
    const text = createLike(cell, 't');
    setText(text, value);
    holder.appendChild(text);
    cell.appendChild(holder);
    return;
  }
  const node = createLike(cell, 'v');
  setText(node, String(Number(value)));
  if (typeof value === 'boolean') {
    cell.setAttribute('t', 'b');
  }
  cell.appendChild(node);
}

/**
 * The header and totals cells of a table repeat what its definition says; one without the other
 * makes the workbook damaged.
 */
function assertNotTableEdge(pack: OfficePackage, part: string, column: number, row: number): void {
  for (const target of relationshipsOf(pack, part)) {
    if (!target.type.endsWith('/table')) {
      continue;
    }
    const table = rootOf(readPart(pack, target.part));
    const { left, right, top, bottom } = areaOf(table.getAttribute('ref') ?? '');
    // xmldom answers '' for an attribute that is not there; a table has a header unless it says 0.
    const headers = table.getAttribute('headerRowCount') === '0' ? 0 : 1;
    const totals = Number(table.getAttribute('totalsRowCount'));
    const isEdge = (row >= top && row < top + headers) || (row <= bottom && row > bottom - totals);
    if (isEdge && column >= left && column <= right) {
      throw unsupported();
    }
  }
}

/** Only the first cell of a merged block is shown; a value in another one would be lost to sight. */
function assertNotCovered(document: Document, column: number, row: number): void {
  const isCovered = elements(document, 'mergeCell').some((node) => {
    const area = areaOf(node.getAttribute('ref') ?? '');
    return holds(area, column, row) && (column !== area.left || row !== area.top);
  });
  if (isCovered) {
    throw unsupported();
  }
}

function setCell(
  pack: OfficePackage,
  part: string,
  document: Document,
  op: OpOf<EditOpKind.SET_CELL>,
): void {
  const data = sheetDataOf(document);
  const [, letters = '', digits = ''] = /^([A-Z]+)(\d+)$/u.exec(op.cell) ?? [];
  const rowIndex = Number(digits);
  const column = columnNumber(letters);
  if (rowIndex > XLSX_MAX_ROWS || column > XLSX_MAX_COLUMNS) {
    throw new OfficeEditError(FileErrorCode.LIMIT_EXCEEDED, null, { limit: 'cell', got: rowIndex });
  }
  assertNotTableEdge(pack, part, column, rowIndex);
  assertNotCovered(document, column, rowIndex);
  const rows = children(data, 'row');
  let row = rows.find((candidate) => rowNumber(candidate) === rowIndex);
  if (row === undefined) {
    row = createLike(data, 'row');
    row.setAttribute('r', digits);
    data.insertBefore(row, rows.find((candidate) => rowNumber(candidate) > rowIndex) ?? null);
  }
  const cells = children(row, 'c');
  let cell = cells.find((candidate) => columnOf(candidate) === column);
  if (cell === undefined) {
    cell = createLike(data, 'c');
    cell.setAttribute('r', op.cell);
    row.removeAttribute('spans');
    row.insertBefore(cell, cells.find((candidate) => columnOf(candidate) > column) ?? null);
  }
  const value = op.value === undefined ? undefined : cellReader(pack)(op.value, cell);
  fillCell(cell, value, op.formula);
}

/** The last row that shows something; empty formatted rows below it make way. */
function lastFilledRow(data: Element): Element | undefined {
  const rows = children(data, 'row');
  let last: Element | undefined;
  for (const row of rows) {
    if (children(row, 'c').some((cell) => cell.firstChild !== null)) {
      last = row;
    }
  }
  for (const row of rows.slice(last === undefined ? 0 : rows.indexOf(last) + 1)) {
    data.removeChild(row);
  }
  return last;
}

/** The rows of `sheet` that the ranges of one formula cover. */
function rangesOn(sheet: string, formula: string): { from: number; to: number }[] {
  const found = formula.matchAll(
    // At most 8192 characters, and a plain name is only tried from its first letter.
    // oxlint-disable-next-line security/detect-unsafe-regex
    /(?:(?<!')'((?:[^']|'')+)'|(?<![\p{L}\p{N}_.\\:])([\p{L}\p{N}_.\\]+(?::[\p{L}\p{N}_.\\]+)?))!\$?[A-Z]{0,3}\$?(\d{1,7}):\$?[A-Z]{0,3}\$?(\d{1,7})/giu,
  );
  return [...found]
    .filter(([, quoted, plain]) => {
      const name = (quoted?.replaceAll("''", "'") ?? plain ?? '').toLowerCase();
      // `Jan:Dec!` runs over several sheets, this one may be among them.
      return name === sheet.toLowerCase() || name.includes(':');
    })
    .map(([, , , from, to]) => ({ from: Number(from), to: Number(to) }));
}

/** Every formula of one part that may name a range of another sheet. */
function outsideFormulas(bytes: Buffer): string[] {
  const document = parseXml(bytes);
  const formulas = ['f', 'formula', 'formula1', 'formula2', 'definedName']
    .flatMap((element) => elements(document, element))
    // Excel's own names (print area, filter) are layout, not a total.
    .filter((node) => !(node.getAttribute('name') ?? '').startsWith('_xlnm.'))
    .map((node) => node.textContent ?? '');
  const sources = elements(document, 'worksheetSource').map((node) => {
    const sheet = (node.getAttribute('sheet') ?? '').replaceAll("'", "''");
    return `'${sheet}'!${node.getAttribute('ref') ?? ''}`;
  });
  return [...formulas, ...sources];
}

/**
 * A total on another sheet, a named range, a chart or a pivot table that ends at the last row would
 * silently miss the new ones. A range that takes whole columns or already reaches further is fine.
 */
function assertNothingCounts(
  pack: OfficePackage,
  sheet: SheetRef,
  last: number,
  total: number,
): void {
  for (const [name, bytes] of pack) {
    if (name === sheet.part || !/^xl\/.*\.xml$/u.test(name)) {
      continue;
    }
    for (const formula of outsideFormulas(bytes)) {
      const isMissed = ({ from, to }: { from: number; to: number }): boolean =>
        Math.min(from, to) <= last && Math.max(from, to) >= last && Math.max(from, to) < total;
      if (formula.length > FORMULA_MAX_CHARS || rangesOn(sheet.name, formula).some(isMissed)) {
        throw unsupported();
      }
    }
  }
}

function appendRows(
  pack: OfficePackage,
  sheet: SheetRef,
  document: Document,
  op: OpOf<EditOpKind.APPEND_ROWS>,
): void {
  const data = sheetDataOf(document);
  // A total or a table would silently not cover the new rows.
  const hasRange = elements(data, 'f').some((formula) => formula.textContent?.includes(':'));
  if (hasRange || elements(document, 'tablePart').length > 0) {
    throw unsupported();
  }
  const last = lastFilledRow(data);
  const lastIndex = last === undefined ? 0 : rowNumber(last);
  const total = lastIndex + op.rows.length;
  if (total > XLSX_MAX_ROWS) {
    throw new OfficeEditError(FileErrorCode.LIMIT_EXCEEDED, null, { limit: 'rows', got: total });
  }
  assertNothingCounts(pack, sheet, lastIndex, total);
  const above = new Map(
    (last === undefined ? [] : children(last, 'c')).map((cell) => [columnOf(cell), cell]),
  );
  const read = cellReader(pack);
  for (const [offset, values] of op.rows.entries()) {
    const index = String(lastIndex + offset + 1);
    const row = createLike(data, 'row');
    row.setAttribute('r', index);
    for (const [position, value] of values.entries()) {
      const cell = createLike(data, 'c');
      cell.setAttribute('r', `${columnLetters(position + 1)}${index}`);
      const like = above.get(position + 1);
      const style = like?.getAttribute('s');
      if (style) {
        cell.setAttribute('s', style);
      }
      fillCell(cell, read(value, like), undefined);
      row.appendChild(cell);
    }
    data.appendChild(row);
  }
}

/** The sheet's first view; many writers leave the whole (optional) block out, so it is made. */
function sheetViewOf(document: Document): Element {
  const found = elements(document, 'sheetView')[0];
  if (found !== undefined) {
    return found;
  }
  const root = rootOf(document);
  // Schema order: the views come before the format, the columns and the data.
  const next = ['sheetFormatPr', 'cols', 'sheetData'].flatMap((name) => children(root, name))[0];
  if (next === undefined) {
    throw unsupported();
  }
  const views = createLike(next, 'sheetViews');
  const view = createLike(next, 'sheetView');
  view.setAttribute('workbookViewId', '0');
  views.appendChild(view);
  root.insertBefore(views, next);
  return view;
}

function freezePanes(document: Document, op: OpOf<EditOpKind.FREEZE_PANES>): void {
  const view = sheetViewOf(document);
  // Where the sheet was scrolled to when it was saved: the frozen rows would be taken from there.
  view.removeAttribute('topLeftCell');
  for (const node of [...children(view, 'pane'), ...children(view, 'selection')]) {
    view.removeChild(node);
  }
  if (op.rows === 0 && op.columns === 0) {
    return;
  }
  const pane = createLike(view, 'pane');
  if (op.columns > 0) {
    pane.setAttribute('xSplit', String(op.columns));
  }
  if (op.rows > 0) {
    pane.setAttribute('ySplit', String(op.rows));
  }
  const corner = `${columnLetters(op.columns + 1)}${String(op.rows + 1)}`;
  const vertical = op.rows > 0 ? 'bottom' : 'top';
  const horizontal = op.columns > 0 ? 'Right' : 'Left';
  pane.setAttribute('topLeftCell', corner);
  pane.setAttribute('activePane', `${vertical}${horizontal}`);
  pane.setAttribute('state', 'frozen');
  view.insertBefore(pane, view.firstChild);
}

export function applySheetOp(
  pack: OfficePackage,
  op: OpOf<EditOpKind.SET_CELL | EditOpKind.APPEND_ROWS | EditOpKind.FREEZE_PANES>,
): void {
  if (op.kind === EditOpKind.SET_CELL && (op.value === undefined) === (op.formula === undefined)) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.BAD_PLAN);
  }
  const sheet = pickSheet(pack, op.sheet);
  const { part } = sheet;
  const document = readPart(pack, part);
  if (op.kind === EditOpKind.FREEZE_PANES) {
    freezePanes(document, op);
    writePart(pack, part, document);
    return;
  }
  if (op.kind === EditOpKind.SET_CELL) {
    setCell(pack, part, document, op);
  } else {
    appendRows(pack, sheet, document, op);
  }
  // The recorded used range is optional and now stale.
  for (const dimension of elements(document, 'dimension')) {
    dimension.parentNode?.removeChild(dimension);
  }
  writePart(pack, part, document);
}
