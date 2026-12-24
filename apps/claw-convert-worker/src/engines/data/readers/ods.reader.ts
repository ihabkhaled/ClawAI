import { FileErrorCode, FileLossNote } from '@claw/shared-types';

import { SHEET_TIME_DAY } from '../data.constants';
import { DataError } from '../data.error';
import type { Cell, DataContext, Dataset, Table } from '../data.types';
import { RawNumber } from '../raw-number';
import {
  canonicalNumber,
  isDecimalText,
  isEmptyRow,
  tableFromRows,
} from '../utilities/cell.utility';
import { assertTables, assertWithin } from '../utilities/limits.utility';
import { type XmlTag, xmlTokens } from '../utilities/xml-tokens.utility';
import { readPackage } from '../utilities/zip.utility';

const TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';

// Linear: a letter stands between the digits.
// eslint-disable-next-line security/detect-unsafe-regex
const TIME_VALUE = /^PT(\d+)H(\d+)M(\d+)(?:[.,]\d+)?S$/;

/** The cell being read. `depth` counts what is open inside its paragraph; notes hold no paragraph. */
type OpenCell = { tag: XmlTag; paragraphs: string[]; inParagraph: boolean; skipped: number };

function repeat(tag: XmlTag, attribute: string): number {
  const count = Number(tag.attribute(TABLE, attribute) ?? '1');
  return Number.isInteger(count) && count > 0 ? count : 1;
}

function numberCell(cell: OpenCell, shown: string | null): Cell {
  const raw = cell.tag.attribute(OFFICE, 'value') ?? '';
  // LibreOffice stores a calculated yes or no as the number 1 or 0.
  const isTruth = /^of:=(?:TRUE|FALSE)\(\)$/.test(cell.tag.attribute(TABLE, 'formula') ?? '');
  if (isTruth && (raw === '1' || raw === '0')) {
    return raw === '1';
  }
  // Not a number, whatever the type says: only the text the sheet shows is taken.
  return isDecimalText(raw) ? (canonicalNumber(raw) ?? new RawNumber(raw)) : shown;
}

function dateCell(value: string): Cell {
  const text = value.replace(/\.\d+$/, '');
  const date = new Date(text.includes('T') ? `${text}Z` : text);
  return Number.isNaN(date.getTime()) ? value : date;
}

/** A time of day is one; a longer stretch (`26:00:00`) stays text. */
function timeCell(value: string): Cell {
  const [, hours = '', minutes = '', seconds = ''] = TIME_VALUE.exec(value) ?? [];
  if (hours === '') {
    return value;
  }
  const text = [hours, minutes, seconds].map((part) => part.padStart(2, '0')).join(':');
  return Number(hours) < 24 ? new Date(`${SHEET_TIME_DAY}${text}Z`) : text;
}

function cellValue(cell: OpenCell): Cell {
  const shown = cell.paragraphs.length === 0 ? null : cell.paragraphs.join('\n');
  switch (cell.tag.attribute(OFFICE, 'value-type')) {
    case 'float':
    case 'percentage':
    case 'currency': {
      return numberCell(cell, shown);
    }
    case 'boolean': {
      return cell.tag.attribute(OFFICE, 'boolean-value') === 'true';
    }
    case 'date': {
      const value = cell.tag.attribute(OFFICE, 'date-value');
      return value === null ? shown : dateCell(value);
    }
    case 'time': {
      const value = cell.tag.attribute(OFFICE, 'time-value');
      return value === null ? shown : timeCell(value);
    }
    default: {
      return shown;
    }
  }
}

/** Reads the sheets as the tags go by: a tree of a million cells would not fit in the job's memory. */
class SheetReader {
  readonly tables: Table[] = [];
  private readonly used = { cells: 0 };
  private rows: Cell[][] = [];
  private widest = 0;
  private row: Cell[] = [];
  private blanks = 0;
  private rowCount = 1;
  private cell: OpenCell | null = null;
  private sheet: string | null = null;

  constructor(private readonly context: DataContext) {}

  open(tag: XmlTag): void {
    if (this.cell !== null) {
      this.insideCell(this.cell, tag);
    } else if (tag.is(TABLE, 'table')) {
      this.sheet = tag.attribute(TABLE, 'name') ?? '';
      this.rows = [];
      this.widest = 0;
    } else if (this.sheet !== null && tag.is(TABLE, 'table-row')) {
      this.row = [];
      this.blanks = 0;
      this.rowCount = repeat(tag, 'number-rows-repeated');
    } else if (tag.is(TABLE, 'table-cell') || tag.is(TABLE, 'covered-table-cell')) {
      this.cell = { tag, paragraphs: [], inParagraph: false, skipped: 0 };
    }
  }

  close(tag: XmlTag): void {
    const { cell } = this;
    if (cell !== null) {
      if (cell.skipped > 0) {
        cell.skipped -= 1;
      } else if (tag.is(TEXT, 'p')) {
        cell.inParagraph = false;
      } else if (tag.is(TABLE, 'table-cell') || tag.is(TABLE, 'covered-table-cell')) {
        this.endCell(cell);
      }
    } else if (tag.is(TABLE, 'table-row')) {
      this.endRow();
    } else if (tag.is(TABLE, 'table') && this.sheet !== null) {
      this.used.cells += this.rows.length * this.widest;
      this.tables.push(tableFromRows(this.sheet, this.rows, this.context));
      this.sheet = null;
    }
  }

  text(words: string): void {
    if (this.cell?.inParagraph === true && this.cell.skipped === 0) {
      this.append(this.cell, words);
    }
  }

  private append(cell: OpenCell, words: string): void {
    cell.paragraphs.push(`${cell.paragraphs.pop() ?? ''}${words}`);
  }

  private insideCell(cell: OpenCell, tag: XmlTag): void {
    if (cell.skipped > 0) {
      cell.skipped += 1;
    } else if (!cell.inParagraph) {
      // A comment or a drawing in the cell is not its value.
      cell.inParagraph = tag.is(TEXT, 'p');
      if (cell.inParagraph) {
        cell.paragraphs.push('');
      } else {
        cell.skipped = 1;
      }
    } else if (tag.is(TEXT, 's')) {
      const count = Number(tag.attribute(TEXT, 'c') ?? '1') || 1;
      assertWithin('cellChars', count, this.context.values.maxCells);
      this.append(cell, ' '.repeat(Math.max(count, 0)));
    } else if (tag.is(TEXT, 'tab')) {
      this.append(cell, '\t');
    } else if (tag.is(TEXT, 'line-break')) {
      this.append(cell, '\n');
    }
  }

  /** Trailing blank repeats (often a million) are only materialised when something follows them. */
  private endCell(cell: OpenCell): void {
    this.cell = null;
    const value = cellValue(cell);
    const count = repeat(cell.tag, 'number-columns-repeated');
    if (value === null) {
      this.blanks += count;
      return;
    }
    const width = this.row.length + this.blanks + count;
    assertWithin('columns', width, this.context.values.maxColumns);
    for (; this.blanks > 0; this.blanks -= 1) {
      this.row.push(null);
    }
    for (let copy = 0; copy < count; copy += 1) {
      this.row.push(value);
    }
  }

  private endRow(): void {
    const { row, rowCount, context } = this;
    if (this.sheet === null || isEmptyRow(row)) {
      return;
    }
    assertWithin('rows', this.rows.length + rowCount - 1, context.values.maxRows);
    // Every row is padded to the widest one, over all sheets.
    this.widest = Math.max(this.widest, row.length);
    const padded = (this.rows.length + rowCount) * this.widest;
    assertWithin('cells', this.used.cells + padded, context.values.maxCells);
    for (let copy = 0; copy < rowCount; copy += 1) {
      this.rows.push(row);
    }
  }
}

export async function readOds(bytes: Buffer, context: DataContext): Promise<Dataset> {
  const parts = await readPackage(bytes, context);
  const content = parts.find((part) => part.name === 'content.xml');
  if (content === undefined) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'not_a_spreadsheet' });
  }
  const xml = content.bytes.toString('utf8');
  const reader = new SheetReader(context);
  let sheets = 0;
  for (const token of xmlTokens(xml, context.values.maxDepth)) {
    if (token.kind === 'text') {
      reader.text(token.text);
    } else if (token.kind === 'open') {
      sheets += token.tag.is(TABLE, 'table') ? 1 : 0;
      assertWithin('tables', sheets, context.values.maxTables);
      reader.open(token.tag);
    } else {
      reader.close(token.tag);
    }
  }
  if (sheets === 0) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'empty' });
  }
  assertTables(reader.tables, context);
  const notes = [FileLossNote.FORMATTING];
  if (xml.includes('table:formula=')) {
    notes.push(FileLossNote.FORMULAS);
  }
  return { kind: 'tables', tables: reader.tables, notes };
}
