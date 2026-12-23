/* oxlint-disable security/detect-non-literal-fs-filename -- worker-named inputs, engine-named outputs */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate as yieldToAbort } from 'node:timers/promises';

import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  type FileErrorParams,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobMiss,
  type FileJobOutput,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import { ZipFile } from 'yazl';

import { DataError } from '../data/data.error';
import type { DataSettingValues } from '../data/data.types';
import { OfficeEditError } from '../office-edit/errors/office-edit.error';
import { readPackage } from '../office-edit/utilities/package.utility';
import { docxTemplate } from './docx-template.utility';
import {
  LISTED_FIELDS_MAX,
  NAME_MAX_CHARS,
  OUTPUT_BASE_NAME,
  TABLE_FORMATS,
  TEMPLATE_FORMATS,
  TOKEN_CHARS,
  TOKEN_CLOSE,
  TOKEN_OPEN,
  XML_INVALID_CHARS,
} from './mail-merge.constants';
import { MailMergeReason } from './mail-merge.enum';
import { MailMergeError, overLimit } from './mail-merge.error';
import type {
  MailMergeValues,
  MergedDocument,
  MergeTable,
  MergeTemplate,
  TokenFor,
} from './mail-merge.types';
import { readMergeTable } from './table.utility';
import { textTemplate } from './text-template.utility';

const HANDLED_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.MAIL_MERGE,
  FileOpType.MERGE,
  FileOpType.SHEETS,
]);

type Plan = {
  template: FileJobInput;
  table: FileJobInput;
  tableIndex: number;
  isCombined: boolean;
  sheet: number;
};

type Row = { number: number; values: string[] };

type Bound = { template: MergeTemplate; columns: readonly number[] };

type Failure = { errorCode: FileErrorCode; errorParams?: FileErrorParams };

/** "First Name", "first_name" and "FIRST  NAME" are one field. */
function fieldKey(name: string): string {
  return name
    .normalize('NFC')
    .replaceAll(/[\s_]+/gu, ' ')
    .trim()
    .toLowerCase();
}

function refuse(reason: MailMergeReason, extra: FileErrorParams = {}): MailMergeError {
  return new MailMergeError(FileErrorCode.UNSUPPORTED_SOURCE, reason, extra);
}

function failureOf(error: unknown, signal: AbortSignal): Failure {
  if (signal.aborted) {
    return { errorCode: FileErrorCode.TIMEOUT };
  }
  if (error instanceof MailMergeError) {
    return { errorCode: error.errorCode, errorParams: error.params };
  }
  if (error instanceof OfficeEditError) {
    return { errorCode: error.code, errorParams: error.params };
  }
  if (error instanceof DataError) {
    return { errorCode: error.errorCode, errorParams: error.errorParams ?? {} };
  }
  return { errorCode: FileErrorCode.CONVERSION_FAILED };
}

/** Which input is the template and which the table: the user may attach them in either order. */
function planOf(job: FileJob): Plan {
  const template = job.inputs.find((input) => TEMPLATE_FORMATS.has(input.format));
  const table = job.inputs.find((input) => TABLE_FORMATS.has(input.format));
  if (job.inputs.length !== 2 || template === undefined || table === undefined) {
    throw refuse(MailMergeReason.NEEDS_TEMPLATE_AND_TABLE);
  }
  if (job.outputFormat !== template.format && job.outputFormat !== FileFormat.ZIP) {
    throw new MailMergeError(FileErrorCode.UNSUPPORTED_FORMAT, null);
  }
  const tableIndex = job.inputs.indexOf(table);
  const sheets = job.ops.find((op) => op.type === FileOpType.SHEETS);
  const sheet = sheets?.keep[0] ?? 1;
  if (!Number.isInteger(sheet) || sheet < 1) {
    throw new MailMergeError(FileErrorCode.UNSUPPORTED_SOURCE, MailMergeReason.NO_ROWS);
  }
  const isCombined = job.ops.some((op) => op.type === FileOpType.MERGE);
  return { template, table, tableIndex, isCombined, sheet };
}

async function loadTemplate(
  job: FileJob,
  input: FileJobInput,
  table: MergeTable,
  values: MailMergeValues,
): Promise<Bound> {
  const max = Math.min(values.maxTemplateBytes, job.limits.maxInputBytes);
  if (input.bytes > max) {
    throw overLimit('templateBytes', input.bytes, max);
  }
  // The name as written wins, then the first column whose name reads the same.
  const exact = new Map(
    [...table.columns.entries()].reverse().map(([index, name]) => [name, index]),
  );
  const alike = new Map(
    [...table.columns.entries()].reverse().map(([index, name]) => [fieldKey(name), index]),
  );
  const columns: number[] = [];
  const unknown = new Set<string>();
  let placeholders = 0;
  const tokenFor: TokenFor = (name, isDoubleBrace) => {
    const column = exact.get(name.trim()) ?? alike.get(fieldKey(name));
    if (column === undefined) {
      // «…» is also a quotation mark, so only a known one is a field. {{…}} is always a field.
      if (isDoubleBrace) {
        unknown.add(name.trim());
      }
      return null;
    }
    placeholders += 1;
    const known = columns.indexOf(column);
    const index = known === -1 ? columns.push(column) - 1 : known;
    if (columns.length > values.maxFields) {
      throw overLimit('fields', columns.length, values.maxFields);
    }
    if (placeholders > values.maxPlaceholders) {
      throw overLimit('placeholders', placeholders, values.maxPlaceholders);
    }
    return `${TOKEN_OPEN}${String(index)}${TOKEN_CLOSE}`;
  };
  const bytes = await readFile(input.path);
  const bounds = {
    maxEntries: job.limits.maxEntries,
    maxInflatedBytes: values.maxInflatedBytes,
  };
  let template: MergeTemplate | null = null;
  try {
    template =
      input.format === FileFormat.DOCX
        ? await docxTemplate(bytes, bounds, tokenFor)
        : textTemplate(bytes, input.format, tokenFor);
  } catch (error: unknown) {
    // An unknown {{field}} stays in the text: name it rather than call the placeholder broken.
    if (unknown.size === 0) {
      throw error;
    }
  }
  if (unknown.size > 0 || template === null) {
    throw refuse(MailMergeReason.UNKNOWN_FIELD, {
      fields: [...unknown].slice(0, LISTED_FIELDS_MAX).join(', '),
      columns: table.columns.slice(0, LISTED_FIELDS_MAX).join(', '),
    });
  }
  if (columns.length === 0) {
    throw refuse(MailMergeReason.NO_PLACEHOLDERS);
  }
  return { template, columns };
}

function cleanValue(value: string): string {
  return value
    .replaceAll(TOKEN_CHARS, '')
    .replaceAll(XML_INVALID_CHARS, '')
    .replaceAll(/\r\n?/gu, '\n');
}

/** The values of one row in token order, or the reason the row cannot be written. */
function rowValues(
  table: MergeTable,
  columns: readonly number[],
  index: number,
  values: MailMergeValues,
): string[] {
  const row = table.rows.at(index) ?? [];
  return columns.map((column) => {
    const value = cleanValue(row.at(column) ?? '');
    const where = { row: index + 1, field: table.columns.at(column) ?? '' };
    if (value.length > values.maxValueChars) {
      throw new MailMergeError(FileErrorCode.LIMIT_EXCEEDED, MailMergeReason.VALUE_TOO_LONG, {
        ...where,
        limit: 'valueChars',
        got: value.length,
        max: values.maxValueChars,
      });
    }
    if (value.trim() === '' && !values.allowEmptyValues) {
      throw new MailMergeError(FileErrorCode.CONVERSION_FAILED, MailMergeReason.EMPTY_VALUE, where);
    }
    return value;
  });
}

function documentName(row: Row, total: number, format: FileFormat): string {
  // Counted in whole characters, so a letter outside the basic plane is never cut in two.
  const label = [...(row.values[0] ?? '').replaceAll(/[^\p{L}\p{M}\p{N} _-]/gu, '_')]
    .slice(0, NAME_MAX_CHARS)
    .join('')
    .trim();
  const number = String(row.number).padStart(String(total).length, '0');
  return `${number}${label === '' ? '' : `-${label}`}.${format}`;
}

async function zipDocuments(documents: readonly MergedDocument[]): Promise<Buffer> {
  const zip = new ZipFile();
  for (const document of documents) {
    zip.addBuffer(document.bytes, document.name);
  }
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) {
    chunks.push(chunk as Buffer);
  }
  const bytes = Buffer.concat(chunks);
  const reopened = await readPackage(bytes, {
    maxEntries: documents.length,
    maxInflatedBytes: documents.reduce((sum, document) => sum + document.bytes.length, 0),
  });
  if (documents.some((item) => reopened.get(item.name)?.equals(item.bytes) !== true)) {
    throw new MailMergeError(FileErrorCode.VERIFY_FAILED, null, { check: 'zip' });
  }
  return bytes;
}

/** Fills one template from one table. Every row is delivered or listed; none is dropped quietly. */
export class MailMergeEngine implements FileEngine {
  readonly id = FileEngineId.MAIL_MERGE;

  constructor(
    private readonly values: MailMergeValues,
    private readonly data: DataSettingValues,
  ) {}

  supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
    return (
      op !== null &&
      HANDLED_OPS.has(op.type) &&
      (TEMPLATE_FORMATS.has(input) || TABLE_FORMATS.has(input)) &&
      (TEMPLATE_FORMATS.has(output) || output === FileFormat.ZIP)
    );
  }

  async run(job: FileJob): Promise<FileJobResult> {
    try {
      return await this.merge(job);
    } catch (error: unknown) {
      return { ok: false, ...failureOf(error, job.signal) };
    }
  }

  private assertJob(job: FileJob): void {
    if (!this.values.enabled) {
      throw new MailMergeError(FileErrorCode.ENGINE_UNAVAILABLE, null);
    }
    const isMerge = job.ops.some((op) => op.type === FileOpType.MAIL_MERGE);
    if (!isMerge || job.ops.some((op) => !HANDLED_OPS.has(op.type))) {
      throw new MailMergeError(FileErrorCode.UNSUPPORTED_FORMAT, null);
    }
  }

  private async merge(job: FileJob): Promise<FileJobResult> {
    this.assertJob(job);
    const plan = planOf(job);
    if (plan.isCombined && (!this.values.combinedEnabled || job.outputFormat === FileFormat.ZIP)) {
      throw refuse(MailMergeReason.COMBINED_OFF);
    }
    const table = await readMergeTable(plan.table, {
      values: this.values,
      data: this.data,
      maxEntries: job.limits.maxEntries,
      sheet: plan.sheet,
    });
    const bound = await loadTemplate(job, plan.template, table, this.values);
    const isSeparate = !plan.isCombined && job.outputFormat !== FileFormat.ZIP;
    if (isSeparate && table.rows.length > job.limits.maxOutputFiles) {
      throw overLimit('outputFiles', table.rows.length, job.limits.maxOutputFiles);
    }
    const { rows, missed } = this.readRows(job, plan, table, bound.columns);
    const documents = plan.isCombined
      ? [await this.combined(job, bound.template, rows, missed)]
      : await this.separate(job, plan, bound.template, rows, missed);
    const [first, ...rest] = await this.save(job, documents);
    if (first === undefined) {
      const { errorCode, errorParams } = missed[0] ?? failureOf(null, job.signal);
      return errorParams ? { ok: false, errorCode, errorParams } : { ok: false, errorCode };
    }
    return {
      ok: true,
      outputs: [first, ...rest],
      ...(table.hasLostFormatting && { lossNotes: [FileLossNote.FORMATTING] }),
      ...(missed.length > 0 && { missed }),
    };
  }

  private readRows(
    job: FileJob,
    plan: Plan,
    table: MergeTable,
    columns: readonly number[],
  ): { rows: Row[]; missed: FileJobMiss[] } {
    const rows: Row[] = [];
    const missed: FileJobMiss[] = [];
    for (const index of table.rows.keys()) {
      try {
        rows.push({ number: index + 1, values: rowValues(table, columns, index, this.values) });
      } catch (error: unknown) {
        missed.push({ inputIndex: plan.tableIndex, ...failureOf(error, job.signal) });
      }
    }
    return { rows, missed };
  }

  /** One document is all or nothing: a bad row fails the job and is named. */
  private async combined(
    job: FileJob,
    template: MergeTemplate,
    rows: readonly Row[],
    missed: readonly FileJobMiss[],
  ): Promise<MergedDocument> {
    const [miss] = missed;
    if (miss !== undefined) {
      throw new MailMergeError(miss.errorCode, null, {
        ...miss.errorParams,
        missedRows: missed.length,
      });
    }
    await yieldToAbort();
    job.signal.throwIfAborted();
    const bytes = await template.combine(
      rows.map((row) => row.values),
      job.limits.maxOutputBytes,
    );
    return { name: `${OUTPUT_BASE_NAME}.${job.outputFormat}`, bytes };
  }

  private async separate(
    job: FileJob,
    plan: Plan,
    template: MergeTemplate,
    rows: readonly Row[],
    missed: FileJobMiss[],
  ): Promise<MergedDocument[]> {
    const documents: MergedDocument[] = [];
    const total = rows.at(-1)?.number ?? 0;
    let size = 0;
    for (const row of rows) {
      await yieldToAbort();
      job.signal.throwIfAborted();
      try {
        const bytes = await template.render(row.values);
        size += bytes.length;
        if (size > job.limits.maxOutputBytes) {
          throw overLimit('outputBytes', size, job.limits.maxOutputBytes);
        }
        documents.push({ name: documentName(row, total, plan.template.format), bytes });
      } catch (error: unknown) {
        const { errorCode, errorParams } = failureOf(error, job.signal);
        // A size or time limit ends the job; only a bad row is listed and passed over.
        if (errorCode === FileErrorCode.LIMIT_EXCEEDED || job.signal.aborted) {
          throw error;
        }
        missed.push({
          inputIndex: plan.tableIndex,
          errorCode,
          errorParams: { ...errorParams, row: row.number },
        });
      }
    }
    return documents;
  }

  private async save(job: FileJob, documents: readonly MergedDocument[]): Promise<FileJobOutput[]> {
    const isZip = job.outputFormat === FileFormat.ZIP && documents.length > 0;
    const files = isZip
      ? [{ name: `${OUTPUT_BASE_NAME}.zip`, bytes: await zipDocuments(documents) }]
      : documents;
    const outputs: FileJobOutput[] = [];
    let size = 0;
    for (const [index, file] of files.entries()) {
      job.signal.throwIfAborted();
      size += file.bytes.length;
      if (size > job.limits.maxOutputBytes) {
        throw overLimit('outputBytes', size, job.limits.maxOutputBytes);
      }
      const target = path.join(job.scratchDir, `${String(index + 1)}.${job.outputFormat}`);
      await writeFile(target, file.bytes, { flag: 'wx' });
      outputs.push({
        path: target,
        format: job.outputFormat,
        bytes: file.bytes.length,
        suggestedName: file.name,
      });
    }
    return outputs;
  }
}
