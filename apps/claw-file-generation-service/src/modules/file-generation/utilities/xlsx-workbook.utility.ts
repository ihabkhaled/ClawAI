import JSZip from 'jszip';

import {
  XLSX_FORMULA_READ_BUDGET_CELLS,
  XLSX_MAIN_NS,
  XLSX_PACKAGE_REL_NS,
  XLSX_REL_NS,
  XLSX_STYLES,
  XLSX_XML_HEADER,
} from '../constants/xlsx.constants';
import {
  XLSX_LINE_HEIGHT,
  XLSX_MAX_CELL_CHARS,
  XLSX_MAX_COLUMN_WIDTH,
  XLSX_MAX_ROW_HEIGHT,
  XLSX_MAX_SHEET_NAME,
  XLSX_MIN_COLUMN_WIDTH,
  XLSX_SHEET_NAME_EDGE_CHARS,
  XLSX_SHEET_NAME_FORBIDDEN,
  XML_INVALID_CODE_POINTS,
} from '../constants/document-render.constants';
import { LimitUnit } from '../../../common/enums';
import { trimChars } from '../../../common/utilities/trim-chars.utility';
import { BlockKind } from '../enums/document-node.enum';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import { FileRenderError } from '../errors/file-render.error';
import type { FileRenderLimits } from '../types/file-render.types';
import type { DocumentBlock, DocumentMeta } from '../types/markdown-document.types';
import type { SheetSpec } from '../types/office-document.types';
import { rowsOfBlock } from './document-table.utility';
import { defaultFileRenderLimits } from './file-render-limits.utility';
import { columnDecimalMark, parseLocaleNumber } from './locale-number.utility';
import { blockIsRtl, flattenBlocks, inlineText } from './markdown-document.utility';
import { displayWidth, wrappedLines } from './text-width.utility';
import { filterRowCount, formulaCell, isTotalsOf } from './xlsx-formula.utility';

/**
 * The answer's tables as an Excel workbook (F3b, ADR-108): one sheet per
 * table, named after the heading above it, with a bold frozen header row, an
 * autofilter and real numbers. Text outside the tables gets a sheet of its own.
 *
 * Written directly as SpreadsheetML: a workbook is a handful of XML parts, and
 * the popular libraries brought 34 MB of old dependencies. Every text cell is
 * an inline string. The one exception is a plain sum over the sheet's own cells (`XLSX_PLAIN_FORMULA`);
 * anything else, a model's `=HYPERLINK(...)` included, is just text.
 */
export async function buildWorkbook(
  blocks: DocumentBlock[],
  meta: DocumentMeta,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Promise<Buffer> {
  const sheets = sheetsFor(blocks, meta, limits);
  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypes(sheets.length));
  zip.file(
    '_rels/.rels',
    `${XLSX_XML_HEADER}<Relationships xmlns="${XLSX_PACKAGE_REL_NS}"><Relationship Id="rId1" Type="${XLSX_REL_NS}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${XLSX_PACKAGE_REL_NS}/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  zip.file('docProps/core.xml', coreProperties(meta.title));
  zip.file('xl/workbook.xml', workbook(sheets));
  zip.file('xl/_rels/workbook.xml.rels', workbookRelationships(sheets.length));
  zip.file('xl/styles.xml', XLSX_STYLES);
  const budget = { cells: XLSX_FORMULA_READ_BUDGET_CELLS };
  for (const [index, sheet] of sheets.entries()) {
    zip.file(`xl/worksheets/sheet${String(index + 1)}.xml`, worksheet(sheet, budget));
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** The sheets an answer becomes: its tables, or its text when it has none. */
export function sheetsFor(
  blocks: DocumentBlock[],
  meta: DocumentMeta,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): SheetSpec[] {
  const { sheets, notes } = splitTablesAndText(blocks, meta);
  if (sheets.length > limits.xlsxMaxSheets) {
    throw new FileRenderError(
      FileRenderErrorCode.LIMIT_EXCEEDED,
      `A workbook can hold at most ${String(limits.xlsxMaxSheets)} sheets. No file was made.`,
      { limit: limits.xlsxMaxSheets, got: sheets.length, what: LimitUnit.SHEETS },
    );
  }
  const lines = sheets.length === 0 ? textLines(blocks) : notes;
  if (lines.length > 0 || sheets.length === 0) {
    // Text beside the tables gets the last sheet; a workbook used to lose it without a word.
    const rows = lines.map((line) => [line]);
    sheets.push({ name: meta.title, rows, hasHeader: false, rtl: meta.rtl });
  }
  return uniqueNames(sheets);
}

/**
 * One sheet per table, named by the heading above it, and every other line of the answer. The title
 * and the one-sentence summary under it are left out: the file's name and description hold them.
 */
function splitTablesAndText(
  blocks: DocumentBlock[],
  meta: DocumentMeta,
): { sheets: SheetSpec[]; notes: string[] } {
  const sheets: SheetSpec[] = [];
  const notes: string[] = [];
  const isTitle = (block: DocumentBlock | undefined): boolean =>
    block?.kind === BlockKind.HEADING && inlineText(block.content).trim() === meta.title;
  const titleIndex = blocks.findIndex(isTitle);
  let heading: string | null = null;
  let isHeadingKept = true;
  const keepHeading = (): void => {
    if (!isHeadingKept && heading !== null) {
      notes.push(heading);
    }
    isHeadingKept = true;
  };
  for (const [index, block] of blocks.entries()) {
    if (block.kind === BlockKind.HEADING) {
      keepHeading();
      heading = inlineText(block.content).trim();
      isHeadingKept = index === titleIndex;
      continue;
    }
    for (const table of flattenBlocks([block])) {
      const rows = rowsOfBlock(table);
      if (rows !== null) {
        const sheet = tableSheet(table, rows, heading ?? meta.title, meta.rtl);
        const above = sheets.at(-1);
        if (above !== undefined && isTotalsOf(sheet, above)) {
          for (const row of sheet.rows.slice(1)) {
            above.rows.push(row);
          }
        } else {
          sheets.push(sheet);
        }
        heading = null;
        isHeadingKept = true;
      }
    }
    const isSummary = index === titleIndex + 1 && block.kind === BlockKind.PARAGRAPH;
    const lines = textLines([block]);
    if (lines.length > 0 && !(isSummary && titleIndex !== -1)) {
      keepHeading();
      for (const line of lines) {
        notes.push(line);
      }
    }
  }
  keepHeading();
  return { sheets, notes };
}

/** The text outside tables, a line per paragraph, list item and line of code. */
function textLines(blocks: DocumentBlock[], indent = ''): string[] {
  return blocks
    .flatMap((block): string[] => {
      switch (block.kind) {
        case BlockKind.HEADING:
        case BlockKind.PARAGRAPH:
          return [`${indent}${inlineText(block.content).trim()}`];
        case BlockKind.LIST:
          return block.items.flatMap((item, index) => {
            const marker = block.ordered ? `${String(block.start + index)}.` : '\u2022';
            const [first = '', ...rest] = textLines(item, `${indent}   `);
            return [`${indent}${marker} ${first.trim()}`, ...rest];
          });
        case BlockKind.QUOTE:
          return textLines(block.blocks, indent);
        case BlockKind.CODE:
          return rowsOfBlock(block) === null ? block.text.split('\n') : [];
        case BlockKind.TABLE:
        case BlockKind.RULE:
          return [];
      }
    })
    .filter((line) => line.trim().length > 0);
}

/** Excel column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let name = '';
  let rest = index + 1;
  while (rest > 0) {
    const digit = (rest - 1) % 26;
    name = String.fromCharCode(65 + digit) + name;
    rest = Math.floor((rest - 1) / 26);
  }
  return name;
}

/** A sheet name Excel accepts: no []:*?/\, not blank, at most 31 characters. */
export function safeSheetName(name: string): string {
  // A loop, not /^'+|'+$/gu: the name is a model's heading, and the regex was quadratic on a long
  // apostrophe run that does not reach the end.
  const cleaned = trimChars(
    name.replaceAll(XLSX_SHEET_NAME_FORBIDDEN, ' '),
    XLSX_SHEET_NAME_EDGE_CHARS,
  ).trim();
  return (cleaned.length > 0 ? cleaned : 'Sheet').slice(0, XLSX_MAX_SHEET_NAME);
}

function tableSheet(
  table: DocumentBlock,
  rows: string[][],
  name: string,
  documentRtl: boolean,
): SheetSpec {
  return {
    name,
    rows,
    hasHeader:
      table.kind === BlockKind.CODE || (table.kind === BlockKind.TABLE && table.header.length > 0),
    rtl: table.kind === BlockKind.TABLE ? blockIsRtl(table, documentRtl) : documentRtl,
  };
}

function uniqueNames(sheets: SheetSpec[]): SheetSpec[] {
  const used = new Set<string>();
  return sheets.map((sheet) => {
    const base = safeSheetName(sheet.name);
    let name = base;
    for (let copy = 2; used.has(name.toLowerCase()); copy += 1) {
      const suffix = ` (${String(copy)})`;
      name = `${base.slice(0, XLSX_MAX_SHEET_NAME - suffix.length)}${suffix}`;
    }
    used.add(name.toLowerCase());
    return { ...sheet, name };
  });
}

function xml(value: string): string {
  return value
    .split('')
    .filter((char) => !XML_INVALID_CODE_POINTS.has(char.charCodeAt(0)))
    .join('')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** The widest row. A loop: spreading a very long sheet into Math.max overflows the stack. */
function columnCount(sheet: SheetSpec): number {
  return sheet.rows.reduce((most, row) => Math.max(most, row.length), 1);
}

function worksheet(sheet: SheetSpec, budget: { cells: number }): string {
  const columns = columnCount(sheet);
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.min(
      XLSX_MAX_COLUMN_WIDTH,
      sheet.rows.reduce(
        (widest, row) => Math.max(widest, widestLine(row.at(column) ?? '') + 2),
        XLSX_MIN_COLUMN_WIDTH,
      ),
    ),
  );
  const cols = widths
    .map(
      (width, index) =>
        `<col min="${String(index + 1)}" max="${String(index + 1)}" width="${String(width)}" customWidth="1"/>`,
    )
    .join('');
  const body = sheet.rows.slice(sheet.hasHeader ? 1 : 0);
  const marks = Array.from({ length: columns }, (_, column) =>
    columnDecimalMark(body.map((row) => row.at(column) ?? '')),
  );
  const rows = sheet.rows
    .map((row, rowIndex) => {
      const header = sheet.hasHeader && rowIndex === 0;
      const cells = row
        .map((value, column) => {
          const reference = `${columnName(column)}${String(rowIndex + 1)}`;
          const live = header
            ? null
            : formulaCell(value, { column, row: rowIndex }, sheet.rows, marks, budget);
          return live === null
            ? cell(reference, value, header, marks.at(column) ?? null)
            : `<c r="${reference}"><f>${live.formula}</f><v>${live.result}</v></c>`;
        })
        .join('');
      return `<row r="${String(rowIndex + 1)}"${rowHeight(row, widths)}>${cells}</row>`;
    })
    .join('');
  const pane = sheet.hasHeader
    ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
    : '';
  const range = `A1:${columnName(columns - 1)}${String(Math.max(filterRowCount(sheet), 1))}`;
  const filter = sheet.hasHeader && sheet.rows.length > 1 ? `<autoFilter ref="${range}"/>` : '';
  return `${XLSX_XML_HEADER}<worksheet xmlns="${XLSX_MAIN_NS}" xmlns:r="${XLSX_REL_NS}"><sheetViews><sheetView workbookViewId="0"${sheet.rtl ? ' rightToLeft="1"' : ''}>${pane}</sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData>${filter}</worksheet>`;
}

/** A row with several lines states its height: not every reader works it out, and shows the first. */
function rowHeight(row: string[], widths: number[]): string {
  const lines = row.reduce(
    (most, value, column) =>
      Math.max(most, wrappedLines(value, widths.at(column) ?? XLSX_MAX_COLUMN_WIDTH)),
    1,
  );
  const height = Math.min(XLSX_MAX_ROW_HEIGHT, lines * XLSX_LINE_HEIGHT);
  return lines === 1 ? '' : ` ht="${String(height)}"`;
}

/** East Asian letters are twice as wide, so their columns used to be cut in half. */
function widestLine(value: string): number {
  return value.split('\n').reduce((widest, line) => Math.max(widest, displayWidth(line)), 0);
}

/** Lines, and text wider than its column, are wrapped: the next cell would cover them. */
function styleOf(value: string, header: boolean): string {
  const wrapped = value.includes('\n') || widestLine(value) > XLSX_MAX_COLUMN_WIDTH;
  const style = (header ? 1 : 0) + (wrapped ? 2 : 0);
  return style === 0 ? '' : ` s="${String(style)}"`;
}

/** Excel cannot open a workbook with a longer cell. A cut never leaves half a character. */
function cellText(value: string): string {
  return value.length <= XLSX_MAX_CELL_CHARS
    ? value
    : value.slice(0, XLSX_MAX_CELL_CHARS).replace(/[\uD800-\uDBFF]$/u, '');
}

function cell(reference: string, value: string, header: boolean, mark: string | null): string {
  const style = styleOf(value, header);
  const number = header ? null : parseLocaleNumber(value, mark);
  return number !== null
    ? `<c r="${reference}"${style}><v>${number}</v></c>`
    : `<c r="${reference}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(cellText(value))}</t></is></c>`;
}

function workbook(sheets: SheetSpec[]): string {
  const entries = sheets
    .map(
      (sheet, index) =>
        `<sheet name="${xml(sheet.name)}" sheetId="${String(index + 1)}" r:id="rId${String(index + 1)}"/>`,
    )
    .join('');
  const filters = sheets
    .map((sheet, index) => {
      const columns = columnCount(sheet);
      return sheet.hasHeader && sheet.rows.length > 1
        ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${String(index)}" hidden="1">'${xml(sheet.name).replaceAll("'", "''")}'!$A$1:$${columnName(columns - 1)}$${String(filterRowCount(sheet))}</definedName>`
        : '';
    })
    .join('');
  return `${XLSX_XML_HEADER}<workbook xmlns="${XLSX_MAIN_NS}" xmlns:r="${XLSX_REL_NS}"><sheets>${entries}</sheets>${filters.length > 0 ? `<definedNames>${filters}</definedNames>` : ''}</workbook>`;
}

function workbookRelationships(count: number): string {
  const sheets = Array.from(
    { length: count },
    (_, index) =>
      `<Relationship Id="rId${String(index + 1)}" Type="${XLSX_REL_NS}/worksheet" Target="worksheets/sheet${String(index + 1)}.xml"/>`,
  ).join('');
  return `${XLSX_XML_HEADER}<Relationships xmlns="${XLSX_PACKAGE_REL_NS}">${sheets}<Relationship Id="rId${String(count + 1)}" Type="${XLSX_REL_NS}/styles" Target="styles.xml"/></Relationships>`;
}

function contentTypes(count: number): string {
  const sheets = Array.from(
    { length: count },
    (_, index) =>
      `<Override PartName="/xl/worksheets/sheet${String(index + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('');
  return `${XLSX_XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${sheets}</Types>`;
}

function coreProperties(title: string): string {
  return `${XLSX_XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title><dc:creator>ClawAI</dc:creator></cp:coreProperties>`;
}
