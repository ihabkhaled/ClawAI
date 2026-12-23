import {
  OCR_LANGUAGES,
  ocrLanguageSettings,
  ocrSettings,
  settingValues,
} from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
  type FileLossNote,
  type FileOp,
} from '@claw/shared-types';

import { runTool } from '../../core/process/run-tool.utility';
import { OCR_IMAGE_INPUTS, OCR_OPS, OCR_OUTPUTS, OCR_TABLE_OUTPUTS } from './ocr.constants';
import { OcrRefusal } from './ocr.error';
import { readPages } from './ocr-pages.utility';
import {
  assertReadable,
  cellsToCheck,
  lossNotesOf,
  reportOf,
  wordsToCheck,
} from './ocr-report.utility';
import { buildTable } from './ocr-table.utility';
import { writeOutputs } from './ocr-write.utility';
import type { OcrContext, OcrSettingValues } from './ocr.types';

function switchedOff(settings: OcrSettingValues, output: FileFormat): boolean {
  return (
    !settings.enabled ||
    (output === FileFormat.PDF && !settings.searchablePdfEnabled) ||
    (OCR_TABLE_OUTPUTS.has(output) && !settings.tableEnabled)
  );
}

function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  return (
    (input === FileFormat.PDF || OCR_IMAGE_INPUTS.has(input)) &&
    (op === null || OCR_OPS.has(op.type)) &&
    OCR_OUTPUTS.has(output)
  );
}

/** Every input and every op, not only the first one the worker checks. */
function accepts(job: FileJob): boolean {
  const known = job.inputs.length > 0 && job.ops.every((op) => OCR_OPS.has(op.type));
  return known && job.inputs.every((input) => supports(input.format, null, job.outputFormat));
}

async function convert(context: OcrContext): Promise<FileJobResult> {
  const { job, settings } = context;
  const pages = await readPages(context);
  const isTable = OCR_TABLE_OUTPUTS.has(job.outputFormat);
  const tables = isTable ? pages.map((page) => buildTable(page.words)) : [];
  const toCheck = isTable ? cellsToCheck(tables, settings) : wordsToCheck(pages);
  const report = reportOf(pages, toCheck, settings);
  assertReadable(pages, report, settings);
  // The file name states how sure the reading is, in digits every language reads.
  const name = report.confidence === null ? 'text' : `ocr-${String(report.confidence)}pct`;
  const request = { context, format: job.outputFormat, pages, tables, name };
  const [first, ...rest] = await writeOutputs(request);
  if (first === undefined) {
    throw new OcrRefusal(FileErrorCode.VERIFY_FAILED, { check: 'empty' });
  }
  const lossNotes: FileLossNote[] = lossNotesOf(job.outputFormat, report, settings);
  return {
    ok: true,
    outputs: [first, ...rest],
    ...(lossNotes.length > 0 && { lossNotes }),
    info: { ocr: report },
  };
}

/** The tesseract codes an admin left on, from the values of `ocrLanguageSettings`. */
export function enabledLanguages(
  values: Readonly<Record<string, number | boolean>>,
): ReadonlySet<string> {
  return new Set(
    OCR_LANGUAGES.filter((code) => new Map(Object.entries(values)).get(code) === true),
  );
}

export function defaultOcrSettings(): OcrSettingValues {
  const languages = enabledLanguages(settingValues(ocrLanguageSettings));
  return { ...settingValues(ocrSettings), languages };
}

/**
 * Scans and photos to text, a searchable PDF or a sheet (slice S25). `settings` and the tool runner
 * are injectable so the host can carry what an admin changed and tests can run without binaries.
 */
export function createOcrEngine(
  overrides: Partial<OcrSettingValues> = {},
  run: typeof runTool = runTool,
): FileEngine {
  const settings: OcrSettingValues = { ...defaultOcrSettings(), ...overrides };
  return {
    id: FileEngineId.OCR,
    supports,
    run: async (job) => {
      if (!accepts(job)) {
        return { ok: false, errorCode: FileErrorCode.UNSUPPORTED_FORMAT };
      }
      if (switchedOff(settings, job.outputFormat)) {
        return { ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE };
      }
      const deadline = Date.now() + job.limits.timeoutMs;
      try {
        return await convert({ job, settings, run, deadline });
      } catch (error: unknown) {
        if (!(error instanceof OcrRefusal)) {
          return { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
        }
        const { errorCode, errorParams } = error;
        return { ok: false, errorCode, ...(errorParams && { errorParams }) };
      }
    },
  };
}

export const ocrEngine: FileEngine = createOcrEngine();
