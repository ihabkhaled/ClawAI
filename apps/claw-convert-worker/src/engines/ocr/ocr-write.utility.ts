import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { csvSafeCell, FileErrorCode, FileFormat, type FileJobOutput } from '@claw/shared-types';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import JSZip from 'jszip';
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { OcrRefusal } from './ocr.error';
import { tableNumbers } from './ocr-number.utility';
import { uncertainCells } from './ocr-report.utility';
import { isRightToLeft } from './ocr-text.utility';
import { runOcrTool } from './ocr-tool.utility';
import type { OcrContext, OcrTable, OcrWriteRequest } from './ocr.types';

function verifyFailed(check: string): OcrRefusal {
  return new OcrRefusal(FileErrorCode.VERIFY_FAILED, { check });
}

/** `bytes` is measured again by the worker. */
function output(file: string, format: FileFormat, name: string): FileJobOutput {
  return { path: file, format, bytes: 0, suggestedName: `${name}.${format}` };
}

function target(context: OcrContext, name: string): string {
  return path.join(context.job.scratchDir, name);
}

async function writeText(request: OcrWriteRequest): Promise<FileJobOutput> {
  const { context, format, pages, name } = request;
  const file = target(context, `result.${format}`);
  const text = pages.map((page) => page.text).join('\n\n');
  await writeFile(file, `${text}\n`, 'utf8');
  if ((await readFile(file, 'utf8')).trim() === '') {
    throw verifyFailed('ocr_no_text');
  }
  return output(file, format, name);
}

async function writeDocx(request: OcrWriteRequest): Promise<FileJobOutput> {
  const { context, pages, name } = request;
  const file = target(context, 'result.docx');
  const paragraphs = pages.flatMap((page, index) =>
    page.text.split('\n').map((line, lineNumber) => {
      const rightToLeft = isRightToLeft(line);
      return new Paragraph({
        bidirectional: rightToLeft,
        pageBreakBefore: index > 0 && lineNumber === 0,
        children: [new TextRun({ text: line, rightToLeft })],
      });
    }),
  );
  const document = new Document({ sections: [{ children: paragraphs }] });
  await writeFile(file, await Packer.toBuffer(document));
  const zip = await JSZip.loadAsync(await readFile(file));
  const body = await zip.file('word/document.xml')?.async('string');
  if (body?.includes('<w:t') !== true) {
    throw verifyFailed('docx_reopen');
  }
  return output(file, FileFormat.DOCX, name);
}

function tablesOf(request: OcrWriteRequest): OcrTable[] {
  const { tables } = request;
  if (!tables.some((table) => table.isTable)) {
    throw verifyFailed('ocr_no_table');
  }
  return tables.filter((table) => table.rows.length > 0);
}

function textCell(value: string): { type: StringConstructor; value: string } {
  return { type: String, value };
}

async function writeXlsx(request: OcrWriteRequest): Promise<FileJobOutput> {
  const { context, name } = request;
  const file = target(context, 'result.xlsx');
  const tables = tablesOf(request);
  const sheets = tables.map((table, index) => {
    const numbers = tableNumbers(table);
    return {
      sheet: String(index + 1),
      rightToLeft: table.rightToLeft,
      data: table.rows.map((row, line) =>
        row.map((cell, column) => {
          const value = numbers.at(line)?.at(column) ?? null;
          return value === null ? cell && textCell(cell.text) : { type: Number, value };
        }),
      ),
    };
  });
  const uncertain = uncertainCells(tables, context.settings).map(({ place, confidence }) => [
    place,
    `${String(confidence)}%`,
  ]);
  const notes =
    uncertain.length === 0
      ? []
      : [{ sheet: 'OCR', rightToLeft: false, data: uncertain.map((row) => row.map(textCell)) }];
  await writeXlsxFile([...sheets, ...notes]).toFile(file);
  if ((await readSheet(file, 1)).length === 0) {
    throw verifyFailed('xlsx_reopen');
  }
  return output(file, FileFormat.XLSX, name);
}

async function writeCsv(request: OcrWriteRequest): Promise<FileJobOutput[]> {
  const { context, name } = request;
  const tables = tablesOf(request);
  const outputs: FileJobOutput[] = [];
  for (const [index, table] of tables.entries()) {
    const file = target(context, `result-${String(index + 1)}.csv`);
    const rows = table.rows.map((row) => row.map((cell) => csvSafeCell(cell?.text ?? '')));
    // The byte order mark makes spreadsheet programs read every script correctly.
    await writeFile(file, stringify(rows, { bom: true }), 'utf8');
    const read = parse(await readFile(file, 'utf8'), { bom: true, relax_column_count: true });
    if (read.length !== rows.length) {
      throw verifyFailed('csv_reopen');
    }
    const suffix = tables.length > 1 ? `-${String(index + 1)}` : '';
    outputs.push(output(file, FileFormat.CSV, `${name}${suffix}`));
  }
  return outputs;
}

async function writePdf(request: OcrWriteRequest): Promise<FileJobOutput> {
  const { context, pages, name } = request;
  const file = target(context, 'result.pdf');
  const parts = pages.map((page) => page.pdfPath).filter((part) => part !== undefined);
  if (parts.length !== pages.length) {
    throw verifyFailed('page_count');
  }
  const args = ['--empty', '--pages', ...parts, '--', file];
  const merged = await runOcrTool(context, ExternalTool.QPDF, args);
  if (merged.status !== ToolStatus.OK) {
    throw verifyFailed('pdf_merge');
  }
  const info = await runOcrTool(context, ExternalTool.PDFINFO, [file]);
  const count = Number(/^Pages:\s+(\d+)/mu.exec(info.stdout.toString('utf8'))?.[1] ?? 0);
  const text = await runOcrTool(context, ExternalTool.PDFTOTEXT, [file, '-']);
  if (count !== pages.length || text.stdout.toString('utf8').trim() === '') {
    throw verifyFailed('pdf_reopen');
  }
  return output(file, FileFormat.PDF, name);
}

/** Writes the asked format and reopens it before it counts. */
export async function writeOutputs(request: OcrWriteRequest): Promise<FileJobOutput[]> {
  switch (request.format) {
    case FileFormat.DOCX: {
      return [await writeDocx(request)];
    }
    case FileFormat.PDF: {
      return [await writePdf(request)];
    }
    case FileFormat.XLSX: {
      return [await writeXlsx(request)];
    }
    case FileFormat.CSV: {
      return writeCsv(request);
    }
    default: {
      return [await writeText(request)];
    }
  }
}
