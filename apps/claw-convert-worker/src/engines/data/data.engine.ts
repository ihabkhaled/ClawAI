import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobMiss,
  type FileJobOutput,
  type FileJobResult,
  type FileLossNote,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';

import { DATA_INPUT_FORMATS, DATA_OPS, DATA_OUTPUT_FORMATS } from './data.constants';
import { DataError } from './data.error';
import type { DataContext, DataJobFailure, DataSettingValues } from './data.types';
import { convertInputs } from './utilities/convert.utility';
import { writeOutput } from './utilities/io.utility';
import { assertWithin } from './utilities/limits.utility';

/** Data and spreadsheet conversion (S14). A model never sees or retypes a row. */
export class DataEngine implements FileEngine {
  readonly id = FileEngineId.DATA;

  constructor(private readonly values: DataSettingValues) {}

  supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
    // Off is answered by the job itself, as "unavailable" and not as a format nobody can make.
    return (
      DATA_INPUT_FORMATS.has(input) &&
      DATA_OUTPUT_FORMATS.has(output) &&
      this.isOn(input) &&
      this.isOn(output) &&
      (op === null || DATA_OPS.has(op.type))
    );
  }

  async run(job: FileJob): Promise<FileJobResult> {
    try {
      return await this.convert(job);
    } catch (error) {
      return { ok: false, ...this.failureOf(error, job.signal) };
    }
  }

  private isOn(format: FileFormat): boolean {
    const switches = new Map<FileFormat, boolean>([
      [FileFormat.ODS, this.values.odsEnabled],
      [FileFormat.PARQUET, this.values.parquetEnabled],
      [FileFormat.SQL, this.values.sqlEnabled],
    ]);
    return switches.get(format) ?? true;
  }

  private failureOf(error: unknown, signal: AbortSignal): DataJobFailure {
    if (signal.aborted) {
      return { errorCode: FileErrorCode.TIMEOUT };
    }
    if (error instanceof DataError) {
      const { errorCode, errorParams } = error;
      return errorParams ? { errorCode, errorParams } : { errorCode };
    }
    return { errorCode: FileErrorCode.CONVERSION_FAILED };
  }

  /** A merge reads every input into one result; otherwise each input is its own conversion. */
  private groups(job: FileJob): FileJobInput[][] {
    const merge = job.ops.find((op) => op.type === FileOpType.MERGE);
    if (merge === undefined) {
      return job.inputs.map((input) => [input]);
    }
    const order = merge.order ?? job.inputs.map((_, index) => index + 1);
    const inputs = order.flatMap((value) => job.inputs.slice(value - 1, value));
    const complete = new Set(order).size === job.inputs.length && inputs.length === order.length;
    if (!complete || order.some((value) => !Number.isInteger(value) || value < 1)) {
      throw new DataError(FileErrorCode.UNSUPPORTED_SOURCE, { reason: 'merge_order' });
    }
    return [inputs];
  }

  private assertJob(job: FileJob): void {
    if (!this.values.enabled) {
      throw new DataError(FileErrorCode.ENGINE_UNAVAILABLE);
    }
    if (job.inputs.length === 0) {
      throw new DataError(FileErrorCode.SOURCE_MISSING);
    }
    const supported = job.inputs.every((input) =>
      this.supports(input.format, null, job.outputFormat),
    );
    if (!supported || job.ops.some((op) => !DATA_OPS.has(op.type))) {
      throw new DataError(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    const total = job.inputs.reduce((sum, input) => sum + input.bytes, 0);
    assertWithin('inputBytes', total, job.limits.maxInputBytes);
  }

  private async convert(job: FileJob): Promise<FileJobResult> {
    this.assertJob(job);
    const context: DataContext = { values: this.values, maxEntries: job.limits.maxEntries };
    const outputs: FileJobOutput[] = [];
    const missed: FileJobMiss[] = [];
    const notes = new Set<FileLossNote>();
    let total = 0;
    for (const [inputIndex, inputs] of this.groups(job).entries()) {
      job.signal.throwIfAborted();
      try {
        const sources = inputs.map((input) => job.inputs.indexOf(input));
        const converted = await convertInputs(job, inputs, context);
        const size = converted.files.reduce((sum, file) => sum + file.bytes.length, total);
        assertWithin('outputBytes', size, job.limits.maxOutputBytes);
        const count = outputs.length + converted.files.length;
        assertWithin('outputFiles', count, job.limits.maxOutputFiles);
        total = size;
        for (const file of converted.files) {
          const saved = await this.save(job, outputs.length + 1, file);
          outputs.push({ ...saved, sources });
        }
        for (const note of converted.notes) {
          notes.add(note);
        }
      } catch (error) {
        missed.push({ inputIndex, ...this.failureOf(error, job.signal) });
      }
    }
    const [first, ...rest] = outputs;
    if (first === undefined || job.signal.aborted) {
      const [miss] = missed;
      const errorCode = miss?.errorCode ?? FileErrorCode.CONVERSION_FAILED;
      return miss?.errorParams
        ? { ok: false, errorCode, errorParams: miss.errorParams }
        : { ok: false, errorCode };
    }
    return {
      ok: true,
      outputs: [first, ...rest],
      ...(notes.size > 0 && { lossNotes: [...notes] }),
      ...(missed.length > 0 && { missed }),
    };
  }

  private async save(
    job: FileJob,
    index: number,
    file: { name: string; bytes: Buffer },
  ): Promise<FileJobOutput> {
    const format = job.outputFormat;
    const target = await writeOutput(job.scratchDir, index, format, file.bytes);
    const name = file.name.replaceAll(/[^\p{L}\p{M}\p{N}._ -]/gu, '_').replace(/^[. ]+/, '');
    return {
      path: target,
      format,
      bytes: file.bytes.length,
      suggestedName: `${name.slice(0, 80) || 'data'}.${format}`,
    };
  }
}
