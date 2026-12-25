import { FileErrorCode } from '@claw/shared-types';
import type { Document, Element } from '@xmldom/xmldom';

import {
  CHART_PART,
  FORMULA_ELEMENTS,
  SHEET_PARTS_LEFT_ALONE,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ROWS,
} from '../constants/office-edit.constants';
import { type EditOpKind, EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage, OpOf, RemovedLines, SheetRef } from '../types/office-edit.types';
import {
  carried,
  moved,
  movedAreas,
  movedFormula,
  movedSpan,
  removedBy,
} from './moved-references.utility';
import { areaOf, columnLetters, columnOf } from './references.utility';
import { relationshipsOf } from './relationships.utility';
import { pickSheet, sheetsOf } from './sheet-list.utility';
import { children, elements, readPart, setText, writePart } from './xml.utility';

function unsupported(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
}

function drop(node: Element): void {
  node.parentNode?.removeChild(node);
}

/** Parts of a sheet that name cells in ways this engine does not rewrite. */
function assertMovable(pack: OfficePackage, part: string, document: Document): void {
  const hasForeignPart = relationshipsOf(pack, part).some(({ type }) =>
    /\/(?:table|pivotTable|comments|threadedComment|slicer)$/u.test(type),
  );
  const hasForeignBlock = ['customSheetViews', 'scenarios', 'dataConsolidate', 'cellWatches'].some(
    (name) => elements(document, name).length > 0,
  );
  const hasNewerRules = elements(document, 'extLst').some(
    (list) => elements(list, 'sqref').length > 0 || elements(list, 'f').length > 0,
  );
  const hasMovingScale = elements(document, 'cfvo').some(
    (node) => node.getAttribute('type') === 'formula',
  );
  if (hasForeignPart || hasForeignBlock || hasNewerRules || hasMovingScale) {
    throw unsupported();
  }
}

/** Gives every cell of a shared formula its own text: the first one may be the one that goes. */
function unshare(document: Document): void {
  const first = new Map<string, { text: string; column: number; row: number }>();
  for (const node of elements(document, 'f').filter((one) => one.getAttribute('t') === 'shared')) {
    const { left: column, top: row } = areaOf((node.parentNode as Element).getAttribute('r') ?? '');
    const index = node.getAttribute('si') ?? '';
    const text = node.textContent ?? '';
    if (text !== '') {
      first.set(index, { text, column, row });
    }
    const source = first.get(index);
    if (source === undefined) {
      throw unsupported();
    }
    const by = { columns: column - source.column, rows: row - source.row };
    setText(node, carried(source.text, by));
    for (const name of ['t', 'ref', 'si']) {
      node.removeAttribute(name);
    }
  }
}

/** The filled cells of the sheet without the deleted ones, each with its new address. */
function moveCells(document: Document, { isRows, lines, gone }: RemovedLines): void {
  for (const row of elements(document, 'sheetData').flatMap((data) => children(data, 'row'))) {
    const number = Number(row.getAttribute('r'));
    if (!Number.isInteger(number) || number < 1) {
      throw unsupported();
    }
    if (isRows && gone.has(number)) {
      drop(row);
      continue;
    }
    const next = isRows ? moved(number, lines) : number;
    row.setAttribute('r', String(next));
    row.removeAttribute('spans');
    for (const cell of children(row, 'c')) {
      const column = columnOf(cell);
      if (!isRows && gone.has(column)) {
        drop(cell);
      } else {
        const place = isRows ? column : moved(column, lines);
        cell.setAttribute('r', `${columnLetters(place)}${String(next)}`);
      }
    }
  }
}

/** Joined cells shrink with the sheet; what they show stands in their first cell, which has to stay. */
function moveMerges(document: Document, removed: RemovedLines): void {
  for (const node of elements(document, 'mergeCell')) {
    const reference = node.getAttribute('ref') ?? '';
    const { left, right, top, bottom } = areaOf(reference);
    const [start, end] = removed.isRows ? [top, bottom] : [left, right];
    const next = movedAreas(reference, removed);
    if (next !== '' && removed.gone.has(start) && end > start) {
      throw unsupported();
    }
    const [from, to] = next.split(':');
    if (next === '' || from === to) {
      drop(node);
    } else {
      node.setAttribute('ref', next);
    }
  }
  for (const list of elements(document, 'mergeCells')) {
    const count = children(list, 'mergeCell').length;
    if (count === 0) {
      drop(list);
    } else {
      list.setAttribute('count', String(count));
    }
  }
}

/** A rule reads its formula from its first cell: when that one goes, from the first one that stays. */
function moveRules(document: Document, sheet: string, removed: RemovedLines): void {
  for (const rule of ['conditionalFormatting', 'dataValidation'].flatMap((name) =>
    elements(document, name),
  )) {
    const areas = rule.getAttribute('sqref') ?? '';
    const next = movedAreas(areas, removed);
    if (next === '') {
      drop(rule);
      continue;
    }
    const [origin = ''] = areas.trim().split(/\s+/u);
    if (movedAreas(origin, removed) === '') {
      throw unsupported();
    }
    const { left, top } = areaOf(origin);
    const { isRows, gone } = removed;
    let first = isRows ? top : left;
    while (gone.has(first)) {
      first += 1;
    }
    const by = { columns: isRows ? 0 : first - left, rows: isRows ? first - top : 0 };
    for (const node of ['formula', 'formula1', 'formula2'].flatMap((name) =>
      elements(rule, name),
    )) {
      const formula = node.textContent ?? '';
      setText(node, movedFormula(carried(formula, by), { sheet, own: sheet, removed }));
    }
    rule.setAttribute('sqref', next);
  }
  for (const list of elements(document, 'dataValidations')) {
    const count = children(list, 'dataValidation').length;
    if (count === 0) {
      drop(list);
    } else {
      list.setAttribute('count', String(count));
    }
  }
}

/** The other places of a sheet that name cells: links, filters, protected and ignored ranges. */
function moveNamedPlaces(document: Document, removed: RemovedLines): void {
  for (const [name, attribute] of [
    ['hyperlink', 'ref'],
    ['autoFilter', 'ref'],
    ['protectedRange', 'sqref'],
    ['ignoredError', 'sqref'],
  ] as const) {
    for (const node of elements(document, name)) {
      const isByColumn = !removed.isRows && children(node, 'filterColumn').length > 0;
      if (isByColumn) {
        // It counts its columns from its own first one.
        throw unsupported();
      }
      const next = movedAreas(node.getAttribute(attribute) ?? '', removed);
      if (next === '') {
        drop(node);
      } else {
        node.setAttribute(attribute, next);
      }
    }
  }
  for (const name of ['hyperlinks', 'protectedRanges', 'ignoredErrors']) {
    for (const list of elements(document, name)) {
      if (list.getElementsByTagName('*').length === 0) {
        drop(list);
      }
    }
  }
  // Optional: what was sorted, the used range and what was selected.
  for (const name of ['sortState', 'dimension', 'selection']) {
    for (const node of elements(document, name)) {
      drop(node);
    }
  }
}

/** Widths of columns, page breaks and the frozen part of the sheet. */
function moveLayout(document: Document, removed: RemovedLines): void {
  const { isRows, lines } = removed;
  for (const column of isRows ? [] : elements(document, 'col')) {
    const from = Number(column.getAttribute('min'));
    const to = Number(column.getAttribute('max'));
    const span = movedSpan([from, to], removed);
    if (span === null) {
      drop(column);
    } else {
      column.setAttribute('min', String(span[0]));
      column.setAttribute('max', String(span[1]));
    }
  }
  for (const list of elements(document, 'cols')) {
    if (children(list, 'col').length === 0) {
      drop(list);
    }
  }
  // Breaks at a fixed place mean nothing once the rows move; the program sets its own again.
  for (const list of elements(document, isRows ? 'rowBreaks' : 'colBreaks')) {
    drop(list);
  }
  for (const view of elements(document, 'sheetView')) {
    // The frozen lines are counted from where the sheet was scrolled to when it was saved.
    const first = areaOf(
      view.hasAttribute('topLeftCell') ? (view.getAttribute('topLeftCell') ?? '') : 'A1',
    );
    view.removeAttribute('topLeftCell');
    for (const pane of children(view, 'pane')) {
      if (!(pane.getAttribute('state') ?? '').startsWith('frozen')) {
        pane.removeAttribute('topLeftCell');
        continue;
      }
      const name = isRows ? 'ySplit' : 'xSplit';
      const start = isRows ? first.top : first.left;
      const count = Number(pane.getAttribute(name));
      const left = lines.filter((line) => line >= start && line < start + count).length;
      if (count > left) {
        pane.setAttribute(name, String(count - left));
      } else {
        pane.removeAttribute(name);
      }
      const [x, y] = ['xSplit', 'ySplit'].map((axis) => Number(pane.getAttribute(axis)));
      if (!x && !y) {
        drop(pane);
      } else {
        pane.setAttribute('topLeftCell', `${columnLetters((x ?? 0) + 1)}${String((y ?? 0) + 1)}`);
      }
    }
  }
}

/** A chart or picture stays beside the rows it stood at. */
function moveDrawings(
  pack: OfficePackage,
  part: string,
  { isRows, gone, lines }: RemovedLines,
): void {
  const drawings = relationshipsOf(pack, part).filter(({ type }) => type.endsWith('/drawing'));
  for (const { part: name } of drawings) {
    const document = readPart(pack, name);
    const edge = isRows ? XLSX_MAX_ROWS : XLSX_MAX_COLUMNS;
    for (const corner of ['from', 'to'].flatMap((end) => elements(document, end))) {
      // Counted from 0 here.
      for (const node of children(corner, isRows ? 'row' : 'col')) {
        let line = Number(node.textContent) + 1;
        while (gone.has(line) && line < edge) {
          line += 1;
        }
        setText(node, String(moved(line, lines) - 1));
      }
    }
    writePart(pack, name, document);
  }
}

/** Rewrites the formulas under these elements; true when one of them changed. */
function moveFormulas(
  document: Document,
  names: readonly string[],
  where: { sheet: string; own: string; removed: RemovedLines },
): Element[] {
  return names
    .flatMap((name) => elements(document, name))
    .filter((node) => {
      const before = node.textContent ?? '';
      const after = before === '' ? before : movedFormula(before, where);
      if (after !== before) {
        setText(node, after);
      }
      return after !== before;
    });
}

function moveOwnSheet(pack: OfficePackage, sheet: SheetRef, removed: RemovedLines): void {
  const document = readPart(pack, sheet.part);
  assertMovable(pack, sheet.part, document);
  if (
    elements(document, 'f').some(
      (node) => node.hasAttribute('r1') || node.getAttribute('t') === 'array',
    )
  ) {
    throw unsupported();
  }
  unshare(document);
  moveCells(document, removed);
  moveFormulas(document, ['f'], { sheet: sheet.name, own: sheet.name, removed });
  moveMerges(document, removed);
  moveRules(document, sheet.name, removed);
  moveNamedPlaces(document, removed);
  moveLayout(document, removed);
  writePart(pack, sheet.part, document);
  moveDrawings(pack, sheet.part, removed);
}

/** Other sheets, names and charts that count cells of this sheet follow it; anything else refuses. */
function moveElsewhere(pack: OfficePackage, sheet: SheetRef, removed: RemovedLines): void {
  const others = new Map(sheetsOf(pack).map(({ part, name }) => [part, name]));
  for (const [part, bytes] of pack) {
    const isRead = /^xl\/.*\.xml$/u.test(part) && part !== sheet.part;
    if (!isRead || SHEET_PARTS_LEFT_ALONE.test(part) || !mayReadOthers(bytes)) {
      continue;
    }
    const document = readPart(pack, part);
    const isPivotSource = elements(document, 'worksheetSource').some(
      (node) => (node.getAttribute('sheet') ?? '').toLowerCase() === sheet.name.toLowerCase(),
    );
    if (isPivotSource) {
      throw unsupported();
    }
    const own = others.get(part);
    if (own !== undefined) {
      unshare(document);
    }
    const changed = moveFormulas(document, FORMULA_ELEMENTS, {
      sheet: sheet.name,
      own: own ?? '',
      removed,
    });
    const isKnown = own !== undefined || part === 'xl/workbook.xml' || CHART_PART.test(part);
    if (changed.length > 0 && !isKnown) {
      throw unsupported();
    }
    // The points a chart remembers are the old ones; it reads the cells again without them.
    for (const holder of CHART_PART.test(part)
      ? changed.map((node) => node.parentNode as Element)
      : []) {
      for (const cache of ['numCache', 'strCache', 'multiLvlStrCache'].flatMap((name) =>
        children(holder, name),
      )) {
        drop(cache);
      }
    }
    if (changed.length > 0) {
      writePart(pack, part, document);
    }
  }
}

/** A quick look before the part is parsed: only a `!` leads to another sheet. */
function mayReadOthers(bytes: Buffer): boolean {
  return bytes.includes('!') || bytes.includes('worksheetSource');
}

/**
 * Takes whole rows or columns out, as the program itself does it: what is below moves up, and every formula,
 * name, chart, rule and joined cell that counts on the moved cells follows. All or nothing.
 */
export function deleteLines(
  pack: OfficePackage,
  op: OpOf<EditOpKind.DELETE_ROWS | EditOpKind.DELETE_COLUMNS>,
): void {
  const sheet = pickSheet(pack, op.sheet);
  const removed = removedBy(op);
  moveOwnSheet(pack, sheet, removed);
  moveElsewhere(pack, sheet, removed);
}
