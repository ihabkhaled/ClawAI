import type { SentSettings } from '@claw/shared-convert';
import type {
  FileEngine,
  FileEngineId,
  FileFormat,
  FileJobInput,
  FileJobLimits,
  FileJobResult,
  FileOp,
} from '@claw/shared-types';

export type JobScratch = { dir: string; inputDir: string; workDir: string };

export type JobSpec = {
  engine: FileEngineId;
  inputs: readonly FileJobInput[];
  outputFormat: FileFormat;
  ops: readonly FileOp[];
  limits: FileJobLimits;
  /** What an admin set, by full key; the engine falls back to the registry default. */
  settings: SentSettings;
  secrets?: Readonly<Record<string, string>>;
  locale?: string;
};

/** Makes one engine with the settings of one job. */
export type EngineLoader = (settings: SentSettings) => Promise<FileEngine>;

export type EngineLoaders = ReadonlyMap<FileEngineId, EngineLoader>;

/** Runs one job on one engine. Returns a result for every expected failure, including abort. */
export type JobExecutor = {
  engineIds: () => readonly FileEngineId[];
  execute: (spec: JobSpec, workDir: string, signal: AbortSignal) => Promise<FileJobResult>;
};
