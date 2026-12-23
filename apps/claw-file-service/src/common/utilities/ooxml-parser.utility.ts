// OOXML (XLSX / PPTX) text extraction.
//
// Both formats are ZIP containers full of XML parts, so `buffer.toString('utf-8')`
// on one yields deflate noise — which is exactly what this service used to feed
// the models for a spreadsheet. These two functions read the parts that actually
// carry user-visible text and flatten them to something a language model can read.
//
// Deliberately built on `node-stream-zip`, which this service already depends on
// for archive expansion, rather than pulling in a spreadsheet library. We need
// text, not formulas, styles, charts or cell types; a full workbook parser would
// be a large dependency for a small slice of its surface. See
// docs/13-adr/adr-095-attachment-text-extraction-pipeline.md.
//
// An .xlsx IS a ZIP and IS user input, so every entry read here is bounded the
// same way ADR-053 bounds the archive-expansion path: a 2 MB workbook whose
// sharedStrings.xml inflates to several gigabytes is the exact attack that
// pipeline exists to stop, and a second unguarded way to open an archive would
// be a hole in it. The bounds differ in shape only — there is no extraction to
// disk here, so the limits are per-entry and total in-memory bytes.

import { HttpStatus, Logger } from '@nestjs/common';
import { DOCUMENT_TEXT_MAX_CHARS } from '../../modules/files/constants/extract-text.constants';
import type {
  BoundedSheets,
  SheetCell,
  SheetCells,
  SheetRows,
  TableLimits,
  WorkbookCells,
  WorksheetEntry,
} from '../types/sheet-rows.types';
import { BoundedRows } from './bounded-rows.utility';
import StreamZip from 'node-stream-zip';
import { BusinessException } from '../errors/business.exception';
import { displayEntryName } from './display-entry-name.utility';
import { eachElement, elementsOf } from './xml-elements.utility';
import { ODF_CONTENT_ENTRY } from '../../modules/files/constants/marked-package.constants';
import {
  DOCX_DOCUMENT_ENTRY,
  OOXML_MAX_ENTRY_COUNT,
  OOXML_MAX_TOTAL_TEXT_BYTES,
  OOXML_MAX_UNCOMPRESSED_ENTRY_BYTES,
  OOXML_PART_SUFFIX,
  PPTX_NOTES_ENTRY_PATTERN,
  PPTX_SLIDE_ENTRY_PATTERN,
  XLSX_BEFORE_A,
  XLSX_CELL_COLUMN,
  XLSX_CELL_REFERENCE,
  XLSX_COLUMN_LETTERS,
  XLSX_LINK_ID,
  XLSX_LINK_TARGET,
  XLSX_MAX_COLUMNS,
  XLSX_SHARED_STRINGS_ENTRY,
  XLSX_SHEET_LINK,
  XLSX_SHEET_NAME,
  XLSX_WORKBOOK_ENTRY,
  XLSX_WORKBOOK_LINKS_ENTRY,
  XLSX_WORKSHEET_ENTRY_PATTERN,
  XLSX_WORKSHEETS_FOLDER,
} from '../../modules/files/constants/ooxml.constants';

const logger = new Logger('OoxmlParserUtility');

/**
 * Flattens a workbook to one tab-separated line per row, grouped by sheet.
 *
 * Shared strings are resolved so cells read as their text rather than as the
 * integer index Excel stores in the sheet part. Sheet names are emitted as
 * headings so a model can cite "the Q3 Revenue sheet" instead of "sheet 1".
 */
export async function extractTextFromXlsx(filePath: string): Promise<string> {
  logger.debug('extractTextFromXlsx: reading a workbook');
  const zip = new StreamZip.async({ file: filePath, storeEntries: true });
  try {
    const entryNames = await readEntryNames(zip);
    const budget = new EntryBudget();
    const sharedStrings = await readSharedStrings(zip, entryNames, budget);
    const worksheets = await readWorksheets(zip, entryNames, budget);

    const blocks: string[] = [];
    // A shared string can be repeated by every cell: stop once the text is over the document limit,
    // which the caller cuts and says so.
    let room = DOCUMENT_TEXT_MAX_CHARS + 1;
    for (const { name, entryName } of worksheets) {
      if (room <= 0) {
        break;
      }
      const xml = await readEntryText(zip, entryName, budget);
      const rows = parseSheetRows(xml, sharedStrings, room);
      room -= rows.reduce((sum, row) => sum + row.length + 1, 0);
      if (rows.length === 0) {
        continue;
      }
      blocks.push(`# Sheet: ${name}\n${rows.join('\n')}`);
    }

    const text = blocks.join('\n\n');
    logger.debug(
      `extractTextFromXlsx: ${String(worksheets.length)} sheet(s), ${String(text.length)} chars`,
    );
    return text;
  } finally {
    await closeQuietly(zip);
  }
}

/**
 * A workbook's sheets as rows of cells, each cell in its own column even when empty cells were left
 * out of the file (ADR-315), up to the limits for the whole workbook.
 */
export async function extractSheetsFromXlsx(
  filePath: string,
  limits: TableLimits,
): Promise<BoundedSheets> {
  const zip = new StreamZip.async({ file: filePath, storeEntries: true });
  try {
    const entryNames = await readEntryNames(zip);
    const budget = new EntryBudget();
    const sharedStrings = await readSharedStrings(zip, entryNames, budget);
    const worksheets = await readWorksheets(zip, entryNames, budget);
    const collected = new BoundedRows(limits);
    const sheets: SheetRows[] = [];
    for (const { name, entryName } of worksheets) {
      if (collected.full) {
        break;
      }
      const xml = await readEntryText(zip, entryName, budget);
      addSheetCells(xml, sharedStrings, limits.maxColumns, collected);
      sheets.push({ name, rows: collected.takeTable() });
    }
    return { sheets, cut: collected.cut };
  } finally {
    await closeQuietly(zip);
  }
}

/**
 * Every filled cell of a workbook with the address it really has. The plain text leaves out blank rows
 * and missing cells, so an edit planned from it could land in the wrong cell (2026-12-23).
 */
export async function extractCellsFromXlsx(
  filePath: string,
  maxChars: number,
): Promise<WorkbookCells> {
  const zip = new StreamZip.async({ file: filePath, storeEntries: true });
  try {
    const entryNames = await readEntryNames(zip);
    const budget = new EntryBudget();
    const sharedStrings = await readSharedStrings(zip, entryNames, budget);
    const sheets: SheetCells[] = [];
    let room = maxChars;
    for (const { name, entryName } of await readWorksheets(zip, entryNames, budget)) {
      const cells: SheetCell[] = [];
      sheets.push({ name, cells });
      for (const cell of filledCells(await readEntryText(zip, entryName, budget), sharedStrings)) {
        room -= cell.ref.length + cell.value.length + (cell.formula?.length ?? 0);
        if (room < 0) {
          return { sheets, cut: true };
        }
        cells.push(cell);
      }
    }
    return { sheets, cut: false };
  } finally {
    await closeQuietly(zip);
  }
}

/** Cells without an address of their own are left out: nothing can be planned for them. */
function* filledCells(xml: string, sharedStrings: string[]): Generator<SheetCell> {
  for (const row of eachElement(xml, 'row')) {
    for (const { attributes, inner } of eachElement(row.inner, 'c')) {
      const ref = XLSX_CELL_REFERENCE.exec(attributes)?.[1];
      const value = readCellValue(attributes, inner, sharedStrings);
      const formula = elementsOf(inner, 'f').at(0)?.inner ?? '';
      if (ref !== undefined && (value !== '' || formula !== '')) {
        yield { ref, value, ...(formula === '' ? {} : { formula: decodeXmlEntities(formula) }) };
      }
    }
  }
}

/**
 * Flattens a document to one line per paragraph, tabs and line breaks kept.
 *
 * Read here rather than by mammoth, which inflates with no caps: this path opens
 * the archive once, with the same bounded reader as the workbook and the deck, so
 * the check and the read cannot disagree about what the archive holds. Body text
 * only; headers, footers, notes and comments are not read.
 */
export async function extractTextFromDocxBounded(filePath: string): Promise<string> {
  logger.debug('extractTextFromDocxBounded: reading a document');
  const zip = new StreamZip.async({ file: filePath, storeEntries: true });
  try {
    const entryNames = await readEntryNames(zip);
    if (!entryNames.includes(DOCX_DOCUMENT_ENTRY)) {
      return '';
    }
    const xml = await readEntryText(zip, DOCX_DOCUMENT_ENTRY, new EntryBudget());
    return parseWordParagraphs(xml).join('\n');
  } finally {
    await closeQuietly(zip);
  }
}

/** The words of an ODT, ODS or ODP: a line per paragraph or row, a tab between the cells of a row. */
export async function extractTextFromOpenDocument(filePath: string): Promise<string> {
  const zip = new StreamZip.async({ file: filePath, storeEntries: true });
  try {
    const entryNames = await readEntryNames(zip);
    return entryNames.includes(ODF_CONTENT_ENTRY)
      ? parseOpenDocumentText(await readEntryText(zip, ODF_CONTENT_ENTRY, new EntryBudget()))
      : '';
  } finally {
    await closeQuietly(zip);
  }
}

/** One pass per kind of tag, and no pattern reads past the next tag, so the cost is linear. */
function parseOpenDocumentText(xml: string): string {
  const flat = xml
    .replaceAll(/<\/text:p>(?=<\/table:table-cell>)/g, '')
    .replaceAll(/<\/table:table-cell>|<text:tab\b[^<>]*>/g, '\t')
    .replaceAll(/<\/text:[ph]>|<\/table:table-row>|<text:line-break\b[^<>]*>/g, '\n')
    .replaceAll(/<text:s\b[^<>]*>/g, ' ');
  const between = Array.from(flat.matchAll(/<[^<>]*>|([^<]+|<)/g), ([, text = '']) => text);
  return decodeXmlEntities(between.join(''))
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '')
    .join('\n');
}

/**
 * Flattens a deck to one block per slide, in slide order, with speaker notes.
 *
 * Notes matter more than they look: a deck's argument frequently lives in the
 * notes while the slide itself carries three words and a chart.
 */
export async function extractTextFromPptx(filePath: string): Promise<string> {
  logger.debug('extractTextFromPptx: reading a deck');
  const zip = new StreamZip.async({ file: filePath, storeEntries: true });
  try {
    const entryNames = await readEntryNames(zip);
    const budget = new EntryBudget();
    const slideEntries = entryNames
      .filter((name) => PPTX_SLIDE_ENTRY_PATTERN.test(name))
      .sort(byTrailingNumber);
    const noteEntries = entryNames
      .filter((name) => PPTX_NOTES_ENTRY_PATTERN.test(name))
      .sort(byTrailingNumber);

    const notesBySlide = new Map<number, string>();
    for (const entryName of noteEntries) {
      const xml = await readEntryText(zip, entryName, budget);
      const paragraphs = parseDrawingParagraphs(xml);
      if (paragraphs.length > 0) {
        notesBySlide.set(trailingPartNumber(entryName), paragraphs.join('\n'));
      }
    }

    const blocks: string[] = [];
    for (const [index, entryName] of slideEntries.entries()) {
      const xml = await readEntryText(zip, entryName, budget);
      const paragraphs = parseDrawingParagraphs(xml);
      const notes = notesBySlide.get(trailingPartNumber(entryName));
      if (paragraphs.length === 0 && notes === undefined) {
        continue;
      }
      const lines = [`# Slide ${String(index + 1)}`, ...paragraphs];
      if (notes !== undefined) {
        lines.push(`Speaker notes: ${notes}`);
      }
      blocks.push(lines.join('\n'));
    }

    const text = blocks.join('\n\n');
    logger.debug(
      `extractTextFromPptx: ${String(slideEntries.length)} slide(s), ${String(text.length)} chars`,
    );
    return text;
  } finally {
    await closeQuietly(zip);
  }
}

async function readSharedStrings(
  zip: StreamZip.StreamZipAsync,
  entryNames: string[],
  budget: EntryBudget,
): Promise<string[]> {
  if (!entryNames.includes(XLSX_SHARED_STRINGS_ENTRY)) {
    return [];
  }
  const xml = await readEntryText(zip, XLSX_SHARED_STRINGS_ENTRY, budget);
  // A <si> may hold one <t>, or several when Excel splits a run-formatted
  // string; concatenating the runs restores the cell's original text.
  return elementsOf(xml, 'si').map((item) =>
    elementsOf(item.inner, 't')
      .map((run) => decodeXmlEntities(run.inner))
      .join(''),
  );
}

/**
 * The worksheets in tab order with their own names. The number in a part's name says nothing about
 * either: a workbook whose tabs were moved links them through its relationships. Without readable
 * links the parts are taken in the order of their numbers.
 */
async function readWorksheets(
  zip: StreamZip.StreamZipAsync,
  entryNames: string[],
  budget: EntryBudget,
): Promise<WorksheetEntry[]> {
  const workbook = entryNames.includes(XLSX_WORKBOOK_ENTRY)
    ? await readEntryText(zip, XLSX_WORKBOOK_ENTRY, budget)
    : '';
  const links = entryNames.includes(XLSX_WORKBOOK_LINKS_ENTRY)
    ? await readEntryText(zip, XLSX_WORKBOOK_LINKS_ENTRY, budget)
    : '';
  const targets = new Map(
    [...links.matchAll(/<Relationship\b[^<>]*>/g)].map(([tag]) => [
      attributeOf(tag, XLSX_LINK_ID),
      attributeOf(tag, XLSX_LINK_TARGET).replace(/^\/?(?:xl\/)?/u, 'xl/'),
    ]),
  );
  const tabs = [...workbook.matchAll(/<sheet\b[^<>]*>/g)].map(([tag]) => ({
    name: attributeOf(tag, XLSX_SHEET_NAME),
    entryName: targets.get(attributeOf(tag, XLSX_SHEET_LINK)) ?? '',
  }));
  const linked = tabs.filter(
    ({ entryName }) =>
      entryName.startsWith(XLSX_WORKSHEETS_FOLDER) && entryNames.includes(entryName),
  );
  if (linked.length > 0) {
    return linked;
  }
  return entryNames
    .filter((name) => XLSX_WORKSHEET_ENTRY_PATTERN.test(name))
    .sort(byTrailingNumber)
    .map((entryName, index) => ({
      name: tabs.at(index)?.name ?? `Sheet ${String(index + 1)}`,
      entryName,
    }));
}

function attributeOf(tag: string, pattern: RegExp): string {
  return decodeXmlEntities(pattern.exec(tag)?.[1] ?? '');
}

function parseSheetRows(xml: string, sharedStrings: string[], maxChars: number): string[] {
  const rows: string[] = [];
  let used = 0;
  for (const row of eachElement(xml, 'row')) {
    const cells: string[] = [];
    for (const cell of eachElement(row.inner, 'c')) {
      const value = readCellValue(cell.attributes, cell.inner, sharedStrings);
      cells.push(value);
      used += value.length + 1;
      if (used > maxChars) {
        break;
      }
    }
    // A row of nothing but empty cells is layout, not content.
    if (cells.some((cell) => cell.length > 0)) {
      rows.push(cells.join('\t'));
    }
    if (used > maxChars) {
      break;
    }
  }
  return rows;
}

/** Each row's cells by column; a cell past the column limit is left out, never padded up to. */
function addSheetCells(
  xml: string,
  sharedStrings: string[],
  maxColumns: number,
  collected: BoundedRows,
): void {
  for (const row of eachElement(xml, 'row')) {
    const cells: string[] = [];
    let beyond = false;
    let next = 0;
    for (const cell of eachElement(row.inner, 'c')) {
      const column = columnIndex(cell.attributes) ?? next;
      next = column + 1;
      const value = readCellValue(cell.attributes, cell.inner, sharedStrings);
      if (column >= maxColumns) {
        beyond ||= value !== '';
        continue;
      }
      while (cells.length < column) {
        cells.push('');
      }
      cells.splice(column, 1, value);
    }
    collected.cut ||= beyond;
    if (cells.some((cell) => cell.length > 0)) {
      collected.add(cells);
    }
    if (collected.full) {
      return;
    }
  }
}

/** `r="C3"` is column 2. Undefined without a reference, or past the last column Excel has. */
function columnIndex(attributes: string): number | undefined {
  const letters = XLSX_CELL_COLUMN.exec(attributes)?.[1];
  if (letters === undefined) {
    return undefined;
  }
  let column = 0;
  for (let at = 0; at < letters.length; at += 1) {
    column = column * XLSX_COLUMN_LETTERS + (letters.charCodeAt(at) - XLSX_BEFORE_A);
  }
  return column > XLSX_MAX_COLUMNS ? undefined : column - 1;
}

function readCellValue(attributes: string, body: string, sharedStrings: string[]): string {
  const type = /\bt="([^"]*)"/.exec(attributes)?.[1];

  if (type === 'inlineStr') {
    return elementsOf(body, 't')
      .map((run) => decodeXmlEntities(run.inner))
      .join('');
  }

  const rawValue = elementsOf(body, 'v').at(0)?.inner;
  if (rawValue === undefined) {
    return '';
  }

  if (type === 's') {
    const index = Number.parseInt(rawValue, 10);
    // An out-of-range index means a malformed workbook; showing the raw index
    // would be worse than showing nothing, so the cell reads as empty. `.at` is
    // used rather than a bracket read because a shared-string index comes
    // straight out of the uploaded file and must not reach a property lookup.
    return !Number.isInteger(index) || index < 0 ? '' : (sharedStrings.at(index) ?? '');
  }

  return decodeXmlEntities(rawValue);
}

/**
 * WordprocessingML paragraphs, one string per `<w:p>`.
 *
 * `<w:t>` holds only text (no nested tags), so a self-closing `<w:t/>` is not
 * matched and cannot swallow the runs after it.
 */
function parseWordParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  for (const paragraph of elementsOf(xml, 'w:p')) {
    // `[^<>]*` and `[^<]*` stop at the next tag, so a failed attempt never
    // reads past it: no start re-scans what an earlier one already covered.
    const text = [
      ...paragraph.inner.matchAll(
        /<w:t(?=[\s>])[^<>]*>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:br\b[^<>]*\/>/g,
      ),
    ]
      .map((part) => {
        if (part[1] !== undefined) return decodeXmlEntities(part[1]);
        return part[0].startsWith('<w:tab') ? '\t' : '\n';
      })
      .join('')
      .trim();
    if (text.length > 0) {
      paragraphs.push(text);
    }
  }
  return paragraphs;
}

/**
 * DrawingML paragraphs, one string per `<a:p>`.
 *
 * Runs inside a paragraph are concatenated with no separator because a run
 * boundary is a formatting change, not a word boundary — splitting there turns
 * "Local-first inference" into two fragments.
 */
function parseDrawingParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  for (const paragraph of elementsOf(xml, 'a:p')) {
    const text = elementsOf(paragraph.inner, 'a:t')
      .map((run) => decodeXmlEntities(run.inner))
      .join('')
      .trim();
    if (text.length > 0) {
      paragraphs.push(text);
    }
  }
  return paragraphs;
}

// `slide10.xml` must sort after `slide2.xml`. A plain string sort puts it
// second, which silently reorders any deck or workbook with ten or more parts.
function byTrailingNumber(a: string, b: string): number {
  return trailingPartNumber(a) - trailingPartNumber(b);
}

/**
 * The number before `.xml` in a part name (`ppt/slides/slide12.xml` → 12), or 0: what
 * `/(\d+)\.xml$/` captured, read backwards from the end. The regex was quadratic on a long digit
 * run that does not end in `.xml` (2026-11-29); the names come from an uploaded file.
 */
export function trailingPartNumber(entryName: string): number {
  if (!entryName.endsWith(OOXML_PART_SUFFIX)) {
    return 0;
  }
  const end = entryName.length - OOXML_PART_SUFFIX.length;
  let start = end;
  while (start > 0 && isAsciiDigit(entryName.charCodeAt(start - 1))) {
    start -= 1;
  }
  return start === end ? 0 : Number.parseInt(entryName.slice(start, end), 10);
}

function isAsciiDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

/**
 * Tracks how much text one document has been allowed to produce.
 *
 * A per-entry cap alone is not enough: a deck with ten thousand slides, each
 * just under the entry limit, defeats it. The budget is carried across every
 * read for one file so the total is bounded too.
 */
class EntryBudget {
  private remaining = OOXML_MAX_TOTAL_TEXT_BYTES;

  spend(bytes: number, entryName: string): void {
    this.remaining -= bytes;
    if (this.remaining < 0) {
      throw new BusinessException(
        `Document text exceeds ${String(OOXML_MAX_TOTAL_TEXT_BYTES)} bytes (at ${displayEntryName(entryName)})`,
        'OOXML_TEXT_TOO_LARGE',
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}

/**
 * Reads one archive entry, refusing anything that inflates past the caps.
 *
 * The declared uncompressed size is checked BEFORE inflating, so a zip bomb is
 * rejected on its header rather than after it has already filled memory.
 */
async function readEntryText(
  zip: StreamZip.StreamZipAsync,
  entryName: string,
  budget: EntryBudget,
): Promise<string> {
  const entry = await zip.entry(entryName);
  const declaredSize = entry?.size ?? 0;
  if (declaredSize > OOXML_MAX_UNCOMPRESSED_ENTRY_BYTES) {
    throw new BusinessException(
      `Archive entry ${displayEntryName(entryName)} declares ${String(declaredSize)} bytes (limit ${String(OOXML_MAX_UNCOMPRESSED_ENTRY_BYTES)})`,
      'OOXML_ENTRY_TOO_LARGE',
      HttpStatus.BAD_REQUEST,
    );
  }

  const data = await zip.entryData(entryName);
  // The header is a claim, not a guarantee; the inflated buffer is the truth.
  if (data.length > OOXML_MAX_UNCOMPRESSED_ENTRY_BYTES) {
    throw new BusinessException(
      `Archive entry ${displayEntryName(entryName)} inflated to ${String(data.length)} bytes (limit ${String(OOXML_MAX_UNCOMPRESSED_ENTRY_BYTES)})`,
      'OOXML_ENTRY_TOO_LARGE',
      HttpStatus.BAD_REQUEST,
    );
  }
  budget.spend(data.length, entryName);
  return data.toString('utf8');
}

/**
 * The archive's part names, after the checks every reader needs.
 *
 * The count is the central directory's own, so a duplicated name cannot shrink it,
 * and an archive that repeats a name is refused: two parts under one name are read
 * differently by different zip libraries, which is how a part hides from a check.
 */
async function readEntryNames(zip: StreamZip.StreamZipAsync): Promise<string[]> {
  const entryNames = Object.keys(await zip.entries());
  assertEntryCountWithinLimit(entryNames, await zip.entriesCount);
  if ((await zip.entriesCount) !== entryNames.length) {
    throw new BusinessException(
      'Archive repeats an entry name',
      'OOXML_DUPLICATE_ENTRY',
      HttpStatus.BAD_REQUEST,
    );
  }
  return entryNames;
}

/**
 * Rejects an archive with an implausible number of parts before any read.
 *
 * A real workbook or deck has tens of parts. Tens of thousands means a crafted
 * file, and the cost of discovering that one entry at a time is the attack.
 */
function assertEntryCountWithinLimit(entryNames: string[], declaredCount: number): void {
  const count = Math.max(entryNames.length, declaredCount);
  if (count > OOXML_MAX_ENTRY_COUNT) {
    throw new BusinessException(
      `Archive has ${String(count)} entries (limit ${String(OOXML_MAX_ENTRY_COUNT)})`,
      'OOXML_TOO_MANY_ENTRIES',
      HttpStatus.BAD_REQUEST,
    );
  }
}

function decodeXmlEntities(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replaceAll('&amp;', '&');
}

async function closeQuietly(zip: StreamZip.StreamZipAsync): Promise<void> {
  try {
    await zip.close();
  } catch (error: unknown) {
    logger.warn(
      `closeQuietly: failed to close archive — ${error instanceof Error ? error.name : 'unknown'}`,
    );
  }
}
