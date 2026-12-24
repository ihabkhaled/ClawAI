import { FileErrorCode, FileLossNote } from '@claw/shared-types';
import readXlsxFile from 'read-excel-file/node';

import { DataError } from '../data.error';
import type { Cell, DataContext, Dataset, ZipEntryData } from '../data.types';
import { RawNumber } from '../raw-number';
import { tableFromRows } from '../utilities/cell.utility';
import { assertTables, assertWithin } from '../utilities/limits.utility';
import { assertTagsFit, tagEnd } from '../utilities/xml-tag.utility';
import { readPackage, writeZip } from '../utilities/zip.utility';

// Both patterns below are linear: one optional prefix of at most 20 letters, no repeat inside a repeat, and
// a match can only start at a `<`. `data-attacks.spec.ts` times them on millions of hostile characters.
/** A sheet is told by what it holds: the workbook may give its part any name. */
// eslint-disable-next-line security/detect-unsafe-regex
const SHEET_DATA = /<(?:\w{1,20}:)?sheetData[\s/>]/;
/** Only the start of a tag: its attributes are walked by `tagEnd`. */
// eslint-disable-next-line security/detect-unsafe-regex
const ROW_OR_CELL_START = /<(?:\w{1,20}:)?(row|c)(?=[\s/>])/g;
const REFERENCE = /\sr\s*=\s*(?:"([^"]*)"|'([^']*)')/;

function columnNumber(letters: string): number {
  return [...letters].reduce((total, letter) => total * 26 + (letter.charCodeAt(0) - 64), 0);
}

function isSheet(part: ZipEntryData): boolean {
  return part.bytes.includes('sheetData') && SHEET_DATA.test(part.bytes.toString('latin1'));
}

/** Where a row or cell says it stands, in any spelling the workbook reader takes. */
function placeOf(attributes: string): { column?: number; row?: number } {
  const [, double, single] = REFERENCE.exec(attributes) ?? [];
  const written = (double ?? single ?? '').replaceAll(
    /&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi,
    (_: string, hex?: string, decimal?: string) =>
      String.fromCharCode(hex === undefined ? Number(decimal) : Number.parseInt(hex, 16)),
  );
  const letters = /[a-z]+/i.exec(written)?.[0].toUpperCase();
  const digits = /\d+/.exec(written)?.[0];
  return {
    ...(letters !== undefined && { column: columnNumber(letters) }),
    ...(digits !== undefined && { row: Number(digits) }),
  };
}

/** Rows and columns of the grid the reader will build; a cell without a reference is the next one. */
function gridOf(xml: string): { rows: number; columns: number } {
  let row = 0;
  let column = 0;
  let rows = 0;
  let columns = 0;
  for (const { 0: tag, 1: name, index } of xml.matchAll(ROW_OR_CELL_START)) {
    const from = index + tag.length;
    const end = tagEnd(xml, from);
    if (end === null) {
      continue;
    }
    const place = placeOf(xml.slice(from, end));
    if (name === 'row') {
      row = place.row ?? row + 1;
      column = 0;
    } else {
      column = place.column ?? column + 1;
      row = place.row ?? row;
    }
    rows = Math.max(rows, row);
    columns = Math.max(columns, column);
  }
  return { rows, columns };
}

/**
 * The reader builds a dense grid up to the last cell, so one far-away cell would allocate billions.
 * The grid size is checked from the references before anything is built.
 */
function assertGrid(parts: readonly ZipEntryData[], context: DataContext): void {
  let cells = 0;
  for (const part of parts.filter((entry) => isSheet(entry))) {
    const { rows, columns } = gridOf(part.bytes.toString('latin1'));
    assertWithin('rows', rows - 1, context.values.maxRows);
    assertWithin('columns', columns, context.values.maxColumns);
    cells += rows * columns;
  }
  assertWithin('cells', cells, context.values.maxCells);
}

/** The attributes of a cell with a formula, and the first sign of its saved result. */
// Linear: every repeat excludes the character that ends it.
const FORMULA_CELL =
  // eslint-disable-next-line security/detect-unsafe-regex
  /<(?:\w+:)?c\s([^<>]*)>\s*<(?:\w+:)?f(?:\s[^<>]*)?(?:\/>|>[^<]*<\/(?:\w+:)?f>)\s*(?:<(?:\w+:)?v>([^<]?))?/g;

/**
 * Programs such as openpyxl write a formula with no result; only a spreadsheet program works it out.
 * Reading those cells as blank would lose them without a word. An empty text (`t="str"`) is a result.
 */
function assertCalculated(sheets: readonly string[]): void {
  const missing = sheets
    .flatMap((xml) => [...xml.matchAll(FORMULA_CELL)])
    .filter(([, attributes = '', result = '']) => result === '' && !/\bt="str"/.test(attributes));
  if (missing.length > 0) {
    const params = { reason: 'formula_values', got: missing.length };
    throw new DataError(FileErrorCode.UNSUPPORTED_SOURCE, params);
  }
}

/** An integer a JavaScript number cannot hold exactly stays as written. */
function parseNumber(text: string): number | RawNumber {
  const value = Number(text);
  return /^-?\d+$/.test(text) && !Number.isSafeInteger(value) ? new RawNumber(text) : value;
}

/** The library blanks a cell holding `#DIV/0!`; as the result text of a formula it is kept. */
function withErrorTexts(part: ZipEntryData): ZipEntryData {
  if (!isSheet(part)) {
    return part;
  }
  const xml = part.bytes.toString('latin1');
  // Linear, for the same reason.
  // eslint-disable-next-line security/detect-unsafe-regex
  const kept = xml.replaceAll(/(<(?:\w+:)?c\s(?:[^<>]*\s)?t=["'])e(?=["'])/g, '$1str');
  return kept === xml ? part : { name: part.name, bytes: Buffer.from(kept, 'latin1') };
}

export async function readXlsx(bytes: Buffer, context: DataContext): Promise<Dataset> {
  const parts = await readPackage(bytes, context);
  // Any part may be read as XML, whatever its name: the workbook says which is a sheet.
  for (const part of parts) {
    assertTagsFit(part.bytes.toString('latin1'));
  }
  assertGrid(parts, context);
  // Re-packed from the parts just checked, so the library sees exactly those bytes.
  const clean = await writeZip(parts.map((part) => withErrorTexts(part)));
  let sheets;
  try {
    sheets = await readXlsxFile(clean, { trim: false, parseNumber });
  } catch {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'workbook' });
  }
  const tables = sheets.map(({ sheet, data }) => tableFromRows(sheet, data as Cell[][]));
  assertTables(tables, context);
  const notes = [FileLossNote.FORMATTING];
  // Linear: one optional namespace prefix before a literal `f`.
  // eslint-disable-next-line security/detect-unsafe-regex
  const formula = /<(?:\w+:)?f[\s/>]/;
  const calculated = parts
    .filter((part) => isSheet(part))
    .map((part) => part.bytes.toString('latin1'))
    .filter((xml) => formula.test(xml));
  assertCalculated(calculated);
  if (calculated.length > 0) {
    notes.push(FileLossNote.FORMULAS);
  }
  return { kind: 'tables', tables, notes };
}
