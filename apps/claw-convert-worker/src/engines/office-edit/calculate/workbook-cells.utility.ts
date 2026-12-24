/* oxlint-disable security/detect-object-injection -- the index is a counter of this file, never a name from a workbook */
import type { SheetArea } from '../types/office-edit.types';
import { areaOf, columnNumber, holds } from '../utilities/references.utility';
import {
  ERROR_CODES,
  ESCAPED_CHARACTER,
  SHARED_TEXTS_START,
  SHEET_DATA_START,
  SHEET_TOKEN,
} from './calculate.constants';
import type { CellError } from './calculate.enum';
import type { DraftCell, Entry, FormulaCell, Scalar, SheetCells, XmlTag } from './calculate.types';
import { FormulaError, Unknowable } from './operands';

function notUnderstood(): never {
  throw new Unknowable();
}

function attributeOf(attributes: string, name: string): string {
  for (const [, key, double, single] of attributes.matchAll(
    /\s([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu,
  )) {
    if (key === name) {
      return decoded(double ?? single ?? '');
    }
  }
  return '';
}

function decoded(text: string): string {
  return text.includes('&')
    ? text.replaceAll(/&([^;&]*);?/gu, (_, name: string) => {
        const plain = new Map([
          ['amp', '&'],
          ['lt', '<'],
          ['gt', '>'],
          ['quot', '"'],
          ['apos', "'"],
        ]).get(name);
        const [, hex, digits] = /^#(?:x([\da-f]{1,6})|(\d{1,7}))$/iu.exec(name) ?? [];
        const code = hex === undefined ? Number(digits) : Number.parseInt(hex, 16);
        return plain ?? (code <= 0x10ffff ? String.fromCodePoint(code) : notUnderstood());
      })
    : text;
}

/** A text as a cell shows it; undefined when that is not certain. */
function textIn(source: string, attributes: string): string | undefined {
  const text = decoded(source);
  const isKept = attributeOf(attributes, 'xml:space') === 'preserve' || text === text.trim();
  return isKept && !ESCAPED_CHARACTER.test(text) && !text.includes('\r') ? text : undefined;
}

/** The tags of an XML text from one of its elements on. Comments, CDATA and the like are not understood. */
function* tagsOf(xml: string, element: RegExp, tick: (steps: number) => void): Generator<XmlTag> {
  const start = xml.search(element);
  if (start < 0) {
    return;
  }
  if (xml.slice(0, start).includes('<!--')) {
    notUnderstood();
  }
  // A copy, for its place in the text.
  // oxlint-disable-next-line security/detect-non-literal-regexp
  const token = new RegExp(SHEET_TOKEN);
  token.lastIndex = start;
  let first = '';
  for (let match = token.exec(xml); match !== null; match = token.exec(xml)) {
    tick(1);
    const [, slash, name = '', attributes = '', end, text = ''] = match;
    const isEmpty = end === '/';
    yield { name, isEnd: slash === '/', isEmpty, attributes, text: isEmpty ? '' : text };
    first ||= name;
    if (name === first && (slash === '/' || end === '/')) {
      return;
    }
  }
  notUnderstood();
}

/** The texts cells point to; undefined for one we cannot be sure of. */
export function readSharedTexts(
  bytes: Buffer,
  tick: (steps: number) => void,
): (string | undefined)[] {
  const texts: (string | undefined)[] = [];
  let current: string | undefined = '';
  let isPronunciation = false;
  for (const tag of tagsOf(bytes.toString('utf8'), SHARED_TEXTS_START, tick)) {
    if (tag.name === 'si' && !tag.isEnd) {
      current = '';
    }
    if (tag.name === 'rPh') {
      isPronunciation = !tag.isEnd && !tag.isEmpty;
    }
    if (tag.name === 't' && !tag.isEnd && !tag.isEmpty && !isPronunciation) {
      const text = textIn(tag.text, tag.attributes);
      current = current === undefined || text === undefined ? undefined : current + text;
    }
    if (tag.name === 'si' && (tag.isEnd || tag.isEmpty)) {
      texts.push(current);
    }
  }
  return texts;
}

/** The value of a cell; null for a blank one, undefined when it is not certain. */
function valueOf(cell: DraftCell, shared: readonly (string | undefined)[]): Scalar | undefined {
  if (cell.isRich) {
    return undefined;
  }
  if (cell.type === 'inlineStr') {
    return cell.inline;
  }
  if (cell.value === null) {
    return cell.type === 'str' ? '' : null;
  }
  const raw = cell.value.text.trim();
  switch (cell.type) {
    case '':
    case 'n': {
      const number = Number(raw);
      return raw !== '' && Number.isFinite(number) ? number : undefined;
    }
    case 's': {
      return /^\d+$/u.test(raw) ? shared[Number(raw)] : undefined;
    }
    case 'str': {
      return textIn(cell.value.text, cell.value.attributes);
    }
    case 'b': {
      return raw === '1' || raw === 'true';
    }
    case 'e': {
      const code = decoded(raw);
      return ERROR_CODES.has(code) ? new FormulaError(code as CellError) : undefined;
    }
    default: {
      return undefined;
    }
  }
}

function formulaIn(tag: XmlTag): DraftCell['formula'] {
  const reference = attributeOf(tag.attributes, 'ref');
  const type = attributeOf(tag.attributes, 't');
  return {
    text: decoded(tag.text),
    type: type === 'normal' ? '' : type,
    sharedIndex: attributeOf(tag.attributes, 'si'),
    fills: reference === '' ? null : areaOf(reference),
  };
}

class SheetReader {
  readonly cells: SheetCells = { columns: new Map(), shared: new Map(), spills: [] };
  private row = 0;
  private lastColumn = 0;
  private cell: DraftCell | null = null;
  private isPronunciation = false;

  constructor(
    private readonly sheet: string,
    private readonly shared: readonly (string | undefined)[],
  ) {}

  read(tag: XmlTag): void {
    if (tag.name === 'row' && !tag.isEnd) {
      const row = Number(attributeOf(tag.attributes, 'r'));
      if (!Number.isInteger(row) || row <= this.row) {
        notUnderstood();
      }
      this.row = row;
      this.lastColumn = 0;
    } else if (tag.name === 'c') {
      this.readCell(tag);
    } else if (this.cell !== null && !tag.isEnd) {
      this.readInside(this.cell, tag);
    } else if (tag.name === 'rPh') {
      this.isPronunciation = false;
    }
  }

  private readCell(tag: XmlTag): void {
    if (!tag.isEnd) {
      const [, letters = '', digits] =
        /^([A-Z]{1,3})(\d{1,7})$/u.exec(attributeOf(tag.attributes, 'r')) ?? [];
      const column = columnNumber(letters);
      if (column <= this.lastColumn || Number(digits) !== this.row) {
        notUnderstood();
      }
      this.lastColumn = column;
      this.cell = {
        column,
        row: this.row,
        type: attributeOf(tag.attributes, 't'),
        isRich: attributeOf(tag.attributes, 'vm') !== '',
        formula: null,
        value: null,
        inline: '',
      };
    }
    if ((tag.isEnd || tag.isEmpty) && this.cell !== null) {
      this.keep(this.cell);
      this.cell = null;
    }
  }

  private readInside(cell: DraftCell, tag: XmlTag): void {
    if (tag.name === 'f') {
      cell.formula = formulaIn(tag);
    } else if (tag.name === 'v') {
      cell.value = { text: tag.text, attributes: tag.attributes };
    } else if (tag.name === 'rPh') {
      this.isPronunciation = !tag.isEmpty;
    } else if (tag.name === 't' && !this.isPronunciation) {
      const text = tag.isEmpty ? '' : textIn(tag.text, tag.attributes);
      cell.inline =
        cell.inline === undefined || text === undefined ? undefined : cell.inline + text;
    }
  }

  private keep(cell: DraftCell): void {
    const { column, row, formula } = cell;
    const value = valueOf(cell, this.shared);
    if (formula === null && value === null) {
      return;
    }
    let entry: Entry = value ?? null;
    if (formula !== null || value === undefined) {
      // A value we are not sure of is kept like a formula that cannot be worked out.
      const plain = { text: '', type: '', sharedIndex: '', fills: null };
      const place = { sheet: this.sheet, column, row };
      entry = { ...place, ...(formula ?? plain), stored: value ?? undefined };
      this.link(entry);
    }
    const filled = this.cells.columns.get(column) ?? { rows: [], entries: [] };
    this.cells.columns.set(column, filled);
    filled.rows.push(row);
    filled.entries.push(entry);
  }

  private link(formula: FormulaCell): void {
    const { shared, spills } = this.cells;
    if (formula.type === 'shared' && formula.text !== '') {
      shared.set(formula.sharedIndex, shared.has(formula.sharedIndex) ? null : formula);
    } else if (formula.type !== 'shared' && formula.fills !== null) {
      spills.push(formula);
    }
  }
}

/** The filled cells of a worksheet, without a tree of it: that would take many times its size. */
export function readCells(
  bytes: Buffer,
  sheet: string,
  shared: readonly (string | undefined)[],
  tick: (steps: number) => void,
): SheetCells {
  const xml = bytes.toString('utf8');
  if (/transition(?:Evaluation|Entry)\s*=\s*["'](?:1|true)/u.test(xml.slice(0, 4096))) {
    notUnderstood();
  }
  const reader = new SheetReader(sheet, shared);
  for (const tag of tagsOf(xml, SHEET_DATA_START, tick)) {
    reader.read(tag);
  }
  return reader.cells;
}

export function isFormula(entry: Entry | undefined): entry is FormulaCell {
  return typeof entry === 'object' && entry !== null && !(entry instanceof FormulaError);
}

/** The first place in a sorted list that is not below `row`. */
function placeOf(rows: readonly number[], row: number): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((rows[middle] ?? 0) < row) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** The filled cells of an area, column by column from the top down. */
export function* entriesIn(
  cells: SheetCells,
  area: SheetArea,
  tick: (steps: number) => void,
): Generator<{ column: number; row: number; entry: Entry }> {
  const isNarrow = area.right - area.left < cells.columns.size;
  tick(isNarrow ? area.right - area.left + 1 : cells.columns.size);
  const columns = isNarrow
    ? Array.from({ length: area.right - area.left + 1 }, (_, index) => area.left + index)
    : [...cells.columns.keys()]
        .filter((column) => column >= area.left && column <= area.right)
        .sort((a, b) => a - b);
  for (const column of columns) {
    const { rows, entries } = cells.columns.get(column) ?? { rows: [], entries: [] };
    for (let at = placeOf(rows, area.top); (rows[at] ?? Infinity) <= area.bottom; at += 1) {
      tick(1);
      yield { column, row: rows[at] ?? 0, entry: entries[at] ?? null };
    }
  }
}

export function formulaAt(
  cells: SheetCells | null,
  column: number,
  row: number,
): FormulaCell | undefined {
  const { rows, entries } = cells?.columns.get(column) ?? { rows: [], entries: [] };
  const at = placeOf(rows, row);
  const entry = rows[at] === row ? entries[at] : undefined;
  return isFormula(entry) ? entry : undefined;
}

export function touches(a: SheetArea, b: SheetArea): boolean {
  return (
    holds(a, Math.max(a.left, b.left), Math.max(a.top, b.top)) &&
    holds(b, Math.max(a.left, b.left), Math.max(a.top, b.top))
  );
}
