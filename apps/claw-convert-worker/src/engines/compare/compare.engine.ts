import { compareSettings, dataEngineSettings, settingValues } from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  type FileFormat,
  type FileJob,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';

import { DataError } from '../data/data.error';
import { compareSources } from './compare-sources.utility';
import { DATA_FORMATS, DOCUMENT_FORMATS, REPORT_FORMATS, TEXT_FORMATS } from './compare.constants';
import { CompareNote, CompareReason } from './compare.enum';
import { assertWithin, CompareError } from './compare.error';
import type { CompareSettingValues } from './compare.types';
import { readSource } from './read-source.utility';
import { writeReport } from './write-report.utility';

function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  return (
    op?.type === FileOpType.COMPARE &&
    (TEXT_FORMATS.has(input) || DOCUMENT_FORMATS.has(input) || DATA_FORMATS.has(input)) &&
    REPORT_FORMATS.has(output)
  );
}

function assertJob(job: FileJob, values: CompareSettingValues): void {
  if (!values.enabled) {
    throw new CompareError(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  const [op] = job.ops;
  const known = job.inputs.every((input) => supports(input.format, op ?? null, job.outputFormat));
  if (job.ops.length !== 1 || !known) {
    throw new CompareError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (job.inputs.length !== 2) {
    const params = { reason: CompareReason.TWO_FILES, got: job.inputs.length };
    throw new CompareError(FileErrorCode.SOURCE_MISSING, params);
  }
  const size = job.inputs.reduce((sum, input) => sum + input.bytes, 0);
  assertWithin('inputBytes', size, job.limits.maxInputBytes);
}

/** The first input is the old side, the second the new one. */
async function compare(job: FileJob, values: CompareSettingValues): Promise<FileJobResult> {
  assertJob(job, values);
  const deadline = Date.now() + job.limits.timeoutMs;
  const [a, b] = job.inputs as readonly [FileJob['inputs'][number], FileJob['inputs'][number]];
  const first = await readSource(job, a, 1, values, deadline);
  const second = await readSource(job, b, 2, values, deadline);
  if (job.signal.aborted) {
    throw new CompareError(FileErrorCode.TIMEOUT);
  }
  const result = compareSources(first, second, values, job.limits.maxOutputBytes);
  const report = {
    ...result,
    firstFormat: a.format,
    secondFormat: b.format,
    locale: job.locale ?? 'en',
  };
  const output = await writeReport(
    report,
    job.outputFormat,
    job.scratchDir,
    job.limits.maxOutputBytes,
  );
  const formattingLost = result.notes.some(
    (note) => note === CompareNote.TEXT_ONLY || note === CompareNote.VALUES_ONLY,
  );
  return {
    ok: true,
    outputs: [output],
    ...(formattingLost && { lossNotes: [FileLossNote.FORMATTING] }),
  };
}

export function defaultCompareSettings(): CompareSettingValues {
  return { ...settingValues(compareSettings), data: settingValues(dataEngineSettings) };
}

export function createCompareEngine(
  values: CompareSettingValues = defaultCompareSettings(),
): FileEngine {
  return {
    id: FileEngineId.COMPARE,
    supports,
    async run(job): Promise<FileJobResult> {
      try {
        return await compare(job, values);
      } catch (error) {
        if (!(error instanceof CompareError || error instanceof DataError)) {
          return { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
        }
        const { errorCode, errorParams } = error;
        return { ok: false, errorCode, ...(errorParams && { errorParams }) };
      }
    },
  };
}
