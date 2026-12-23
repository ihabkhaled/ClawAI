/* oxlint-disable security/detect-non-literal-fs-filename -- worker-named inputs, engine-named outputs */
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode, FileFormat, type FileJobOutput } from '@claw/shared-types';
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import readXlsxFile from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';

import { columnWidths, linesLook } from '../data/utilities/sheet-look.utility';
import { RTL_LOCALES, XLSX_MAX_CELL_CHARS, XML_FORBIDDEN } from './compare.constants';
import { assertWithin, CompareError } from './compare.error';
import type { CompareReport } from './compare.types';
import { parseXml, readParts } from './read-office.utility';
import {
  headerRow,
  headLines,
  languageOf,
  renderCsv,
  renderHtml,
  renderJson,
  renderMarkdown,
  renderTxt,
  reportRows,
  sheetRows,
  textsFor,
} from './render-text.utility';

const TEXT_RENDERERS = new Map<FileFormat, (report: CompareReport) => string>([
  [FileFormat.TXT, renderTxt],
  [FileFormat.MD, renderMarkdown],
  [FileFormat.HTML, renderHtml],
  [FileFormat.CSV, renderCsv],
  [FileFormat.JSON, renderJson],
]);

function printable(value: string): string {
  return value.replaceAll(XML_FORBIDDEN, '\uFFFD');
}

async function docxBytes(report: CompareReport): Promise<Buffer> {
  const texts = textsFor(report.locale);
  const rtl = RTL_LOCALES.has(languageOf(report.locale));
  const paragraph = (text: string, bold = false): Paragraph =>
    new Paragraph({
      bidirectional: rtl,
      children: [new TextRun({ text: printable(text), bold, rightToLeft: rtl })],
    });
  const row = (cells: readonly string[], bold: boolean): TableRow =>
    new TableRow({
      children: cells.map((cell) => new TableCell({ children: [paragraph(cell, bold)] })),
    });
  const table =
    report.differences.length === 0
      ? []
      : [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: rtl,
            rows: [
              row(headerRow(texts), true),
              ...reportRows(report, texts).map((cells) => row(cells, false)),
            ],
          }),
        ];
  const title = new Paragraph({
    heading: HeadingLevel.HEADING_1,
    text: texts.words.title,
    bidirectional: rtl,
  });
  const head = headLines(report, texts).map((line) => paragraph(line));
  return Packer.toBuffer(new Document({ sections: [{ children: [title, ...head, ...table] }] }));
}

async function xlsxBytes(report: CompareReport): Promise<Buffer> {
  const [header = [], ...rows] = sheetRows(report, textsFor(report.locale));
  const data = [header, ...rows].map((row) =>
    row.map((value) => {
      assertWithin('cellCharacters', value.length, XLSX_MAX_CELL_CHARS);
      // Typed as text, so file content is never a formula.
      const isHeader = row === header;
      return {
        type: String,
        value: printable(value),
        ...linesLook(value),
        alignVertical: 'top',
        ...(isHeader && { fontWeight: 'bold' }),
      };
    }),
  );
  const table = { name: '', columns: header, rows };
  const look = {
    columns: columnWidths(table).map((width) => ({ width })),
    stickyRowsCount: 1,
    rightToLeft: RTL_LOCALES.has(languageOf(report.locale)),
  };
  const sheets = [{ data, sheet: 'Compare', ...look }] as Parameters<typeof writeXlsxFile>[0];
  return writeXlsxFile(sheets).toBuffer();
}

function failed(check: string): never {
  throw new CompareError(FileErrorCode.VERIFY_FAILED, { check });
}

/** Reopens what was written; a report is only reported done when it reads back. */
async function verify(target: string, report: CompareReport, format: FileFormat): Promise<void> {
  const bytes = await readFile(target);
  if (format === FileFormat.XLSX) {
    const sheets = await readXlsxFile(bytes).catch(() => failed('workbook'));
    if (sheets[0]?.data.length !== Math.max(report.differences.length, 1) + 1) {
      failed('rows');
    }
    return;
  }
  if (format === FileFormat.DOCX) {
    const unbounded = { maxEntries: bytes.length, maxTextBytes: Number.MAX_SAFE_INTEGER };
    const parts = await readParts(bytes, /^word\/document\.xml$/, unbounded);
    parseXml(parts.get('word/document.xml') ?? failed('document'));
    return;
  }
  if (bytes.toString('utf8') !== TEXT_RENDERERS.get(format)?.(report)) {
    failed('content');
  }
}

/** Every form of the report holds all of this text, so a long name repeated in each line shows here. */
function textChars({ differences }: CompareReport): number {
  const lengths = differences.map(({ place, before = '', after = '' }) => {
    const { table = '', key = '', column = '', path: at = '' } = place;
    return [table, key, column, at, before, after].reduce((sum, text) => sum + text.length, 0);
  });
  return lengths.reduce((sum, length) => sum + length, 0);
}

export async function writeReport(
  report: CompareReport,
  format: FileFormat,
  scratchDir: string,
  maxOutputBytes: number,
): Promise<FileJobOutput> {
  assertWithin('outputBytes', textChars(report), maxOutputBytes);
  const render = TEXT_RENDERERS.get(format);
  let bytes: Buffer;
  if (render !== undefined) {
    bytes = Buffer.from(render(report), 'utf8');
  } else {
    bytes = format === FileFormat.XLSX ? await xlsxBytes(report) : await docxBytes(report);
  }
  assertWithin('outputBytes', bytes.length, maxOutputBytes);
  const suggestedName = `comparison.${format}`;
  const target = path.join(scratchDir, suggestedName);
  await writeFile(target, bytes);
  await verify(target, report, format);
  return { path: target, format, bytes: (await stat(target)).size, suggestedName };
}
