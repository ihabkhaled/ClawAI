/* oxlint-disable security/detect-non-literal-fs-filename -- input paths come from the worker, the output name is fixed */
import { officeEditSettings, settingValues } from '@claw/shared-convert';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobOutput,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';

import {
  OFFICE_EDIT_FORMATS,
  OUTPUT_BASE_NAME,
  PLAN_MAX_BYTES,
} from './constants/office-edit.constants';
import { readBook } from './ebook/book.utility';
import { BOOK_BASE_NAME, BOOK_XML_PATTERN, PICTURES_LEFT_OUT } from './ebook/ebook.constants';
import { epubParts } from './ebook/epub.utility';
import { EditReason } from './enums/office-edit.enum';
import { OfficeEditError } from './errors/office-edit.error';
import type {
  EditOp,
  OfficeEditValues,
  OfficePackage,
  PackageBounds,
} from './types/office-edit.types';
import { applyEditOp, applyFileOp } from './utilities/apply.utility';
import { withUsualMainPart } from './utilities/main-part.utility';
import { assertEditable, readPackage, writePackage } from './utilities/package.utility';
import { editPlanSchema } from './utilities/plan.schema';
import { slidesOf } from './utilities/slides.utility';
import { settleFormulas } from './utilities/stale-values.utility';
import { verifyPackage, verifyParts } from './utilities/verify.utility';

const SLIDE_OPS: ReadonlySet<FileOpType> = new Set([FileOpType.PAGES, FileOpType.REORDER]);

function overLimit(limit: string, got: number): OfficeEditError {
  return new OfficeEditError(FileErrorCode.LIMIT_EXCEEDED, null, { limit, got });
}

function assertLive(job: FileJob): void {
  if (job.signal.aborted) {
    throw new OfficeEditError(FileErrorCode.TIMEOUT, null);
  }
}

/** The document, and the optional second input: the typed edit plan the host built. */
function pickInputs(job: FileJob): { source: FileJobInput; plan: FileJobInput | undefined } {
  const [source, plan, ...extra] = job.inputs;
  const format = job.outputFormat;
  if (source === undefined) {
    throw new OfficeEditError(FileErrorCode.SOURCE_MISSING, null);
  }
  const isPlanValid = plan === undefined || plan.format === FileFormat.JSON;
  if (source.format !== format || !OFFICE_EDIT_FORMATS.has(format) || !isPlanValid) {
    throw new OfficeEditError(FileErrorCode.UNSUPPORTED_FORMAT, null);
  }
  if (extra.length > 0) {
    throw overLimit('inputFiles', job.inputs.length);
  }
  if (source.bytes > job.limits.maxInputBytes) {
    throw overLimit('inputBytes', source.bytes);
  }
  return { source, plan };
}

async function readPlan(input: FileJobInput | undefined): Promise<EditOp[]> {
  if (input === undefined) {
    return [];
  }
  if (input.bytes > PLAN_MAX_BYTES) {
    throw overLimit('planBytes', input.bytes);
  }
  const source = await readFile(input.path, 'utf8');
  let value: unknown = null;
  try {
    value = JSON.parse(source);
  } catch {
    // Not JSON: the schema refuses the null below.
  }
  const plan = editPlanSchema.safeParse(value);
  if (!plan.success) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.BAD_PLAN);
  }
  return plan.data.operations;
}

/** All or nothing: one op that cannot be applied fails the job. */
function applyAll(
  job: FileJob,
  original: OfficePackage,
  planned: readonly EditOp[],
  values: OfficeEditValues,
): OfficePackage {
  const pack = new Map(original);
  // Text first, so the plan's slide numbers are the ones the user sees; then slides and metadata.
  for (const op of planned) {
    assertLive(job);
    applyEditOp(pack, job.outputFormat, op);
  }
  if (job.outputFormat === FileFormat.XLSX) {
    settleFormulas(pack, planned, original, values);
  }
  let hasChange = planned.length > 0;
  for (const op of job.ops) {
    assertLive(job);
    hasChange = applyFileOp(pack, job.outputFormat, op) || hasChange;
  }
  if (!hasChange) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.NOTHING_TO_CHANGE);
  }
  return pack;
}

function assertOperationCount(total: number, max: number): void {
  if (total > max) {
    throw overLimit('operations', total);
  }
  if (total === 0) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.NOTHING_TO_CHANGE);
  }
}

function boundsOf(job: FileJob, values: OfficeEditValues): PackageBounds {
  return {
    maxEntries: job.limits.maxEntries,
    maxInflatedBytes: Math.min(values.maxInflatedBytes, Math.floor(job.limits.maxMemoryBytes / 4)),
  };
}

async function deliver(job: FileJob, base: string, output: Buffer): Promise<[FileJobOutput]> {
  const name = `${base}.${job.outputFormat}`;
  const target = path.join(job.scratchDir, name);
  await writeFile(target, output, { flag: 'wx' });
  return [{ path: target, format: job.outputFormat, bytes: output.length, suggestedName: name }];
}

/** A Word document as an EPUB: its text, structure and pictures in pages that reflow. */
async function makeBook(job: FileJob, values: OfficeEditValues): Promise<FileJobResult> {
  const [source, ...extra] = job.inputs;
  if (source?.format !== FileFormat.DOCX || extra.length > 0 || job.ops.length > 0) {
    throw new OfficeEditError(FileErrorCode.UNSUPPORTED_FORMAT, null);
  }
  if (source.bytes > job.limits.maxInputBytes) {
    throw overLimit('inputBytes', source.bytes);
  }
  const bounds = boundsOf(job, values);
  const book = readBook(await readPackage(await readFile(source.path), bounds), source.name);
  assertLive(job);
  const parts = epubParts(book);
  if (parts.size > bounds.maxEntries) {
    throw overLimit('entries', parts.size);
  }
  const output = await writePackage(parts);
  if (output.length > job.limits.maxOutputBytes) {
    throw overLimit('outputBytes', output.length);
  }
  const plainParts = [...parts].filter(([name]) => !BOOK_XML_PATTERN.test(name));
  await verifyParts(output, parts, new Map(plainParts), bounds);
  assertLive(job);
  return {
    ok: true,
    outputs: await deliver(job, BOOK_BASE_NAME, output),
    lossNotes: [FileLossNote.LAYOUT],
    ...(book.hasLostPicture && { info: { notes: [PICTURES_LEFT_OUT] } }),
  };
}

async function edit(job: FileJob, values: OfficeEditValues): Promise<FileJobResult> {
  const { source, plan } = pickInputs(job);
  const planned = await readPlan(plan);
  assertOperationCount(planned.length + job.ops.length, values.maxOperations);
  const format = job.outputFormat;
  const bounds = boundsOf(job, values);
  const original = withUsualMainPart(
    await readPackage(await readFile(source.path), bounds),
    format,
  );
  assertEditable(original, format);
  const slides = format === FileFormat.PPTX ? slidesOf(original).length : 0;
  if (slides > job.limits.maxPages) {
    throw overLimit('slides', slides);
  }
  const pack = applyAll(job, original, planned, values);
  const output = await writePackage(pack);
  if (output.length > job.limits.maxOutputBytes) {
    throw overLimit('outputBytes', output.length);
  }
  await verifyPackage(output, pack, original, format, bounds);
  assertLive(job);
  const outputs = await deliver(job, OUTPUT_BASE_NAME, output);
  const isStripped = job.ops.some((op) => op.type === FileOpType.METADATA && !op.keep);
  return {
    ok: true,
    outputs,
    ...(isStripped && { lossNotes: [FileLossNote.METADATA] }),
  };
}

function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  if (output === FileFormat.EPUB) {
    return input === FileFormat.DOCX && op === null;
  }
  const isKnownInput = input === output || input === FileFormat.JSON;
  const isHandled =
    op === null ||
    op.type === FileOpType.METADATA ||
    (output === FileFormat.PPTX && SLIDE_OPS.has(op.type));
  return OFFICE_EDIT_FORMATS.has(output) && isKnownInput && isHandled;
}

/**
 * Changes an uploaded DOCX, XLSX or PPTX in place: only the parts an edit touches are rewritten.
 * Also turns a DOCX into an EPUB.
 */
export function createOfficeEditEngine(
  values: OfficeEditValues = settingValues(officeEditSettings),
): FileEngine {
  return {
    id: FileEngineId.OFFICE_EDIT,
    supports,
    run: async (job) => {
      if (!values.enabled) {
        return { ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE };
      }
      try {
        return await (job.outputFormat === FileFormat.EPUB
          ? makeBook(job, values)
          : edit(job, values));
      } catch (error: unknown) {
        return error instanceof OfficeEditError
          ? { ok: false, errorCode: error.code, errorParams: error.params }
          : { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
      }
    },
  };
}

export const officeEditEngine = createOfficeEditEngine();
