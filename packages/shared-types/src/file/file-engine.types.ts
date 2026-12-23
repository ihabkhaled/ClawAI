import type { FileEngineId } from './file-engine-id.enum';
import type { FileErrorCode } from './file-error-code.enum';
import type { FileFormat } from './file-format.enum';
import type { FileLossNote } from './file-loss-note.enum';
import type { FileOp } from './file-op.types';

/** Filled by the host from registry settings. No engine runs unbounded. */
export type FileJobLimits = {
  timeoutMs: number;
  maxInputBytes: number;
  maxOutputBytes: number;
  maxOutputFiles: number;
  maxMemoryBytes: number;
  maxPages: number;
  maxPixels: number;
  maxEntries: number;
  maxDurationSec: number;
  maxVideoHeight: number;
};

export type FileJobInput = {
  /** Absolute path, already scanned and owner-checked. */
  path: string;
  /** From the scanned bytes, never from the file name. */
  format: FileFormat;
  bytes: number;
  /** The user's name for the file: a label for entries and suggested names, never a path or an argument. */
  name?: string;
};

export type FileJob = {
  inputs: readonly FileJobInput[];
  outputFormat: FileFormat;
  ops: readonly FileOp[];
  /** Empty per-job directory; every output is written inside it. */
  scratchDir: string;
  limits: FileJobLimits;
  signal: AbortSignal;
  /** passwordRef to password. Never logged, stored or put in a command line. */
  secrets?: ReadonlyMap<string, string>;
  /** App locale of text the engine writes itself (a comparison report). English when absent. */
  locale?: string;
};

export type FileJobOutput = {
  path: string;
  format: FileFormat;
  bytes: number;
  suggestedName?: string;
  /** 0-based inputs this output was made from; absent = all of them. Decides whose provenance it carries. */
  sources?: readonly number[];
};

export type FileErrorParams = Readonly<Record<string, string | number>>;

export type FileJobMiss = {
  /** 0-based position in `inputs`. */
  inputIndex: number;
  errorCode: FileErrorCode;
  errorParams?: FileErrorParams;
};

/** How sure a text recognition is. Percentages, 0 to 100; null = the file had its own text. */
export type FileOcrReport = {
  confidence: number | null;
  languages: readonly string[];
  recognisedPages: number;
  textLayerPages: number;
  lowConfidencePages: readonly number[];
  emptyPages: readonly number[];
  /**
   * Numbers that may be misread. `places` names the first of them: the cell of a table (`B2`, or
   * `2!B2` on another sheet), otherwise the number as it was read.
   */
  numbersToCheck?: { count: number; places: readonly string[] };
};

/** Facts the reply should state beside the file: numbers and codes the client translates. */
export type FileJobInfo = {
  ocr?: FileOcrReport;
  notes?: readonly string[];
};

/**
 * `ok` means every output was reopened and verified. `missed` is only for a batch of independent
 * outputs and lists every miss; one output is all or nothing.
 */
export type FileJobResult =
  | {
      ok: true;
      outputs: readonly [FileJobOutput, ...FileJobOutput[]];
      lossNotes?: readonly FileLossNote[];
      missed?: readonly FileJobMiss[];
      info?: FileJobInfo;
    }
  | { ok: false; errorCode: FileErrorCode; errorParams?: FileErrorParams };

export type FileEngine = {
  readonly id: FileEngineId;
  /** `op` is null for a plain conversion. */
  supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean;
  /** Returns an error code for every expected failure, including abort and timeout. */
  run(job: FileJob): Promise<FileJobResult>;
};
