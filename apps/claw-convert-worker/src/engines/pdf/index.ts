import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { pdfSettings, settingValues } from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';

import { fail, overLimit, PdfFailure, refuse } from './pdf-failure';
import { applyOps, isPermutation } from './pdf-ops.utility';
import { writeExport, writePdfs } from './pdf-output.utility';
import { openInput, passwordFor } from './pdf-password.utility';
import { PdfReason } from './pdf-reason.enum';
import { loadPdf, sanitise, savePdf } from './pdf-sanitise.utility';
import { nextPath, qpdf } from './pdf-tool.utility';
import { FORM_DATA_FORMATS, PDF_EXPORT_FORMATS, PDF_EXPORT_OPS, PDF_OPS } from './pdf.constants';
import type {
  PdfDocumentState,
  PdfSanitiseReport,
  PdfSession,
  PdfSettingValues,
  PdfWritten,
} from './pdf.types';

/** JSON and CSV are only the values of a mail merge, so MAIL_MERGE must be the first op. */
function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  if (FORM_DATA_FORMATS.includes(input)) {
    return op?.type === FileOpType.MAIL_MERGE && output === FileFormat.PDF;
  }
  if (input !== FileFormat.PDF) {
    return false;
  }
  if (output === FileFormat.PDF) {
    return op === null || PDF_OPS.includes(op.type);
  }
  return PDF_EXPORT_FORMATS.includes(output) && (op === null || PDF_EXPORT_OPS.includes(op.type));
}

/** The PDFs of the job in the order they are to be joined. */
function documentsOf(job: FileJob): FileJobInput[] {
  if (!job.ops.every((op) => supports(FileFormat.PDF, op, job.outputFormat))) {
    fail(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const mailMerge = job.ops.some((op) => op.type === FileOpType.MAIL_MERGE);
  const inputs = mailMerge ? job.inputs.slice(0, 1) : [...job.inputs];
  if (inputs.length === 0) {
    fail(FileErrorCode.SOURCE_MISSING);
  }
  if (inputs.some((input) => input.format !== FileFormat.PDF)) {
    fail(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const merge = job.ops.find((op) => op.type === FileOpType.MERGE);
  if (merge?.type !== FileOpType.MERGE) {
    return inputs.length === 1 ? inputs : refuse(PdfReason.ONE_FILE_ONLY, { got: inputs.length });
  }
  const order = merge.order ?? inputs.map((_, index) => index + 1);
  if (!isPermutation(order, inputs.length)) {
    refuse(PdfReason.ORDER_INCOMPLETE, { limit: inputs.length, got: order.length });
  }
  return order.flatMap((position) => inputs.slice(position - 1, position));
}

/** Opens every input within the page limit and returns the plain copies. */
async function openAll(
  session: PdfSession,
  inputs: readonly FileJobInput[],
): Promise<{ files: string[]; pages: number }> {
  const { limits, ops } = session.job;
  const password = passwordFor(session, ops, FilePasswordMode.REMOVE);
  const files: string[] = [];
  let pages = 0;
  for (const input of inputs) {
    const file = await openInput(session, input.path, password);
    const counted = Number((await qpdf(session, ['--show-npages', file])).trim());
    if (!(counted >= 1)) {
      fail(FileErrorCode.SOURCE_CORRUPT);
    }
    pages += counted;
    if (pages > limits.maxPages) {
      overLimit(limits.maxPages, pages, 'pages');
    }
    files.push(file);
  }
  return { files, pages };
}

/** Opens every input, joins them, and takes out what must not be passed on. */
async function prepare(
  session: PdfSession,
): Promise<{ document: PdfDocumentState; report: PdfSanitiseReport }> {
  const { job } = session;
  const inputs = documentsOf(job);
  const size = job.inputs.reduce((sum, input) => sum + input.bytes, 0);
  if (size > job.limits.maxInputBytes) {
    overLimit(job.limits.maxInputBytes, size, 'inputBytes');
  }
  const { files, pages } = await openAll(session, inputs);
  let [joined = ''] = files;
  if (files.length > 1) {
    joined = nextPath(session, session.tmpDir, 'pdf');
    await qpdf(session, ['--empty', '--pages', ...files, '--', joined]);
  }
  const loaded = await loadPdf(joined);
  const keep = job.ops.some((op) => op.type === FileOpType.METADATA && op.keep);
  const report = sanitise(loaded, keep);
  const clean = nextPath(session, session.tmpDir, 'pdf');
  await savePdf(loaded, clean);
  return { document: { path: clean, pages }, report };
}

async function convert(session: PdfSession): Promise<PdfWritten> {
  await mkdir(session.tmpDir, { recursive: true });
  await mkdir(session.outDir, { recursive: true });
  const { document, report } = await prepare(session);
  const documents = await applyOps(session, document, report);
  return session.job.outputFormat === FileFormat.PDF
    ? writePdfs(session, documents)
    : {
        outputs: await writeExport(session, documents, session.values.renderDpi),
        isLossy: false,
      };
}

/** What the admin switched off is refused before a file is opened. */
function assertSwitches(job: FileJob, values: PdfSettingValues): void {
  const has = (type: FileOpType): boolean => job.ops.some((op) => op.type === type);
  const isAllowed =
    values.enabled &&
    (values.passwordEnabled || !has(FileOpType.PASSWORD)) &&
    (values.formsEnabled || !has(FileOpType.MAIL_MERGE)) &&
    (values.exportEnabled || job.outputFormat === FileFormat.PDF);
  if (!isAllowed) {
    fail(FileErrorCode.ENGINE_UNAVAILABLE);
  }
}

async function runJob(job: FileJob, values: PdfSettingValues): Promise<FileJobResult> {
  const session: PdfSession = {
    job,
    values,
    tmpDir: path.join(job.scratchDir, 'pdf-tmp'),
    outDir: path.join(job.scratchDir, 'pdf-out'),
    deadline: Date.now() + job.limits.timeoutMs,
    next: 0,
  };
  try {
    assertSwitches(job, values);
    const { outputs, isLossy } = await convert(session);
    const [first, ...rest] = outputs;
    if (first === undefined) {
      return { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
    }
    return {
      ok: true,
      outputs: [first, ...rest],
      ...(job.outputFormat === FileFormat.TXT && { lossNotes: [FileLossNote.LAYOUT] }),
      ...(isLossy && { lossNotes: [FileLossNote.QUALITY] }),
    };
  } catch (error: unknown) {
    return error instanceof PdfFailure
      ? { ok: false, ...error.details }
      : { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
  }
}

/** The registry defaults; the registry passes what an admin changed. */
export function createPdfEngine(overrides: Partial<PdfSettingValues> = {}): FileEngine {
  const values = { ...settingValues(pdfSettings), ...overrides };
  return { id: FileEngineId.PDF, supports, run: (job) => runJob(job, values) };
}

export const pdfEngine = createPdfEngine();
