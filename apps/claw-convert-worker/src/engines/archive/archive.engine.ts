import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { archiveSettings, settingValues } from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobMiss,
  type FileJobOutput,
  type FileJobResult,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';

import { SNIFFED_FORMATS } from '../../core/constants/sniff.constants';
import {
  ARCHIVE_OUTPUT_FORMATS,
  LOCKABLE_FORMATS,
  ZIP_CONTAINER_FORMATS,
} from './archive.constants';
import { ArchiveError, isDiskFull, overLimit } from './archive.error';
import type {
  ArchiveEntry,
  ArchivePlan,
  ArchiveSettingValues,
  ReadContext,
  SkippedCounts,
} from './archive.types';
import { portableEntryName, uniqueNames } from './entry-name.utility';
import {
  assertPositionsExist,
  assertSomething,
  contentIs,
  extensionFormat,
  gather,
  openInput,
  takeEntries,
} from './gather.utility';
import { EXTRACTION_OPS, isArchiveInput, isPacking, planJob, SUPPORTED_OPS } from './plan.utility';
import { lockNotes, writeLocked } from './locked.utility';
import { verifyArchive, writeArchive } from './write-archive.utility';

function missesOf(skipped: ReadonlyMap<number, SkippedCounts>): FileJobMiss[] {
  return [...skipped]
    .filter(([, counts]) => Object.values(counts).some((count) => count > 0))
    .map(([inputIndex, counts]) => ({
      inputIndex,
      errorCode: FileErrorCode.PARTIAL,
      errorParams: { ...counts },
    }));
}

function done(
  outputs: readonly FileJobOutput[],
  skipped: ReadonlyMap<number, SkippedCounts>,
): FileJobResult {
  const [first, ...rest] = outputs;
  if (first === undefined) {
    throw new ArchiveError(FileErrorCode.SOURCE_MISSING);
  }
  const missed = missesOf(skipped);
  return { ok: true, outputs: [first, ...rest], ...(missed.length > 0 && { missed }) };
}

async function pack(job: FileJob, plan: ArchivePlan, context: ReadContext): Promise<FileJobResult> {
  const { items, skipped } = await gather(job, plan, context);
  const names = uniqueNames(items.map((item) => item.name));
  const named = items.map((item, index) => ({ ...item, name: names.at(index) ?? item.name }));
  const target = path.join(job.scratchDir, `archive.${job.outputFormat}`);
  const { level, lockWith: password } = plan;
  await (password === null
    ? writeArchive(job.outputFormat, named, target, level, context)
    : writeLocked(job.outputFormat, named, target, { level, password, context }));
  await verifyArchive(job.outputFormat, named, target, { ...context, password });
  const bytes = (await stat(target)).size;
  if (plan.targetBytes !== null && bytes > plan.targetBytes) {
    throw new ArchiveError(FileErrorCode.TARGET_SIZE_UNREACHABLE, {
      limit: plan.targetBytes,
      got: bytes,
    });
  }
  const output = { path: target, format: job.outputFormat, bytes };
  const result = done([{ ...output, suggestedName: `archive.${job.outputFormat}` }], skipped);
  return { ...result, ...lockNotes(job.outputFormat, password) };
}

/** The fixed listing: what is inside, in archive order. `index` is what the ENTRIES op takes. */
async function list(job: FileJob, context: ReadContext): Promise<FileJobResult> {
  const entries = await openInput(job, 0, { ...context, wants: () => false });
  const listing = {
    entries: entries.map(({ name, size, kind, encrypted }, position) => ({
      index: position + 1,
      name,
      size,
      kind,
      encrypted,
    })),
  };
  const target = path.join(job.scratchDir, 'listing.json');
  await writeFile(target, JSON.stringify(listing, null, 2));
  const bytes = (await stat(target)).size;
  return done(
    [{ path: target, format: FileFormat.JSON, bytes, suggestedName: 'listing.json' }],
    new Map(),
  );
}

/**
 * Whether the name allows this entry to be the requested format. A log or README among text files,
 * and the file inside a plain `.gz`, may have no telling name: `isRequested` then reads the bytes.
 */
function mayMatch(job: FileJob, name: string): boolean {
  const format = extensionFormat(name);
  const unnamedAllowed =
    job.inputs[0]?.format === FileFormat.GZ || job.outputFormat === FileFormat.TXT;
  return format === job.outputFormat || (format === null && unnamedAllowed);
}

async function isRequested(job: FileJob, { name, path: file }: ArchiveEntry): Promise<boolean> {
  return (
    extensionFormat(name) === job.outputFormat ||
    (mayMatch(job, name) && (await contentIs(file ?? '', job.outputFormat)))
  );
}

/** Keeps the entries of the requested format; one the user named that is not refuses the job. */
async function onlyRequested(
  job: FileJob,
  plan: ArchivePlan,
  taken: readonly ArchiveEntry[],
): Promise<ArchiveEntry[]> {
  const kept: ArchiveEntry[] = [];
  for (const entry of taken) {
    const requested = await isRequested(job, entry);
    if (!requested && plan.entries !== null) {
      throw new ArchiveError(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    kept.push(...(requested ? [entry] : []));
  }
  return kept;
}

/** Hands back the chosen files as themselves; all of them must be of the requested format. */
async function extract(
  job: FileJob,
  plan: ArchivePlan,
  context: ReadContext,
): Promise<FileJobResult> {
  const wants = (index: number, name: string): boolean =>
    plan.entries?.has(index + 1) ?? mayMatch(job, name);
  const textFormat = SNIFFED_FORMATS.has(job.outputFormat) ? FileFormat.TXT : job.outputFormat;
  const entries = await openInput(job, 0, { ...context, wants }, textFormat);
  assertPositionsExist(plan, entries.length);
  const { taken: named, skipped } = takeEntries(entries, wants);
  const requested = await onlyRequested(job, plan, named);
  // A file without a byte is no download: the others are handed back and it is counted.
  const taken = requested.filter((entry) => entry.size > 0);
  skipped.empty = requested.length - taken.length;
  assertSomething(taken.length, [skipped]);
  if (taken.length > job.limits.maxOutputFiles) {
    throw overLimit('outputFiles', taken.length, job.limits.maxOutputFiles);
  }
  const names = uniqueNames(
    taken.map((entry) => {
      const portable = portableEntryName(entry.name);
      return portable.slice(portable.lastIndexOf('/') + 1);
    }),
  );
  const outputs: FileJobOutput[] = [];
  for (const [position, entry] of taken.entries()) {
    const target = path.join(job.scratchDir, `out-${String(position + 1)}.${job.outputFormat}`);
    await rename(entry.path ?? '', target);
    const suggestedName = names.at(position) ?? `file.${job.outputFormat}`;
    outputs.push({ path: target, format: job.outputFormat, bytes: entry.size, suggestedName });
  }
  return done(outputs, new Map([[0, skipped]]));
}

function route(job: FileJob, plan: ArchivePlan, context: ReadContext): Promise<FileJobResult> {
  if (isPacking(job)) {
    return pack(job, plan, context);
  }
  const format = job.inputs[0]?.format;
  const openable =
    format !== undefined &&
    (isArchiveInput(format) || (plan.entries !== null && ZIP_CONTAINER_FORMATS.has(format)));
  if (job.inputs.length !== 1 || !openable) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE);
  }
  if (job.ops.some((op) => !EXTRACTION_OPS.has(op.type))) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  return job.outputFormat === FileFormat.JSON && plan.entries === null
    ? list(job, context)
    : extract(job, plan, context);
}

function failure(error: unknown, job: FileJob): FileJobResult {
  if (job.signal.aborted) {
    return { ok: false, errorCode: FileErrorCode.TIMEOUT };
  }
  if (error instanceof ArchiveError) {
    const { errorCode, errorParams } = error;
    return { ok: false, errorCode, ...(errorParams && { errorParams }) };
  }
  const errorCode = isDiskFull(error) ? FileErrorCode.BUSY : FileErrorCode.CONVERSION_FAILED;
  return { ok: false, errorCode };
}

async function run(job: FileJob, settings: ArchiveSettingValues): Promise<FileJobResult> {
  const stagingDir = path.join(job.scratchDir, 'staging');
  try {
    const plan = planJob(job, settings);
    await mkdir(stagingDir);
    return await route(job, plan, {
      limits: job.limits,
      signal: job.signal,
      stagingDir,
      maxCompressionRatio: settings.maxCompressionRatio,
      password: plan.openWith,
      keep: true,
      wants: () => false,
      totals: { entries: 0, bytes: 0 },
    });
  } catch (error: unknown) {
    return failure(error, job);
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
}

function supports(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  if (op !== null && !SUPPORTED_OPS.has(op.type)) {
    return false;
  }
  if (op?.type === FileOpType.PASSWORD && ![input, output].some((it) => LOCKABLE_FORMATS.has(it))) {
    return false;
  }
  if (ARCHIVE_OUTPUT_FORMATS.has(output)) {
    return true;
  }
  // Taking files out: a RAR or GZ is never made, and nothing but the choice of entries applies.
  if (isArchiveInput(output) || (op !== null && !EXTRACTION_OPS.has(op.type))) {
    return false;
  }
  return (
    isArchiveInput(input) || (op?.type === FileOpType.ENTRIES && ZIP_CONTAINER_FORMATS.has(input))
  );
}

export function createArchiveEngine(
  settings: ArchiveSettingValues = settingValues(archiveSettings),
): FileEngine {
  return { id: FileEngineId.ARCHIVE, supports, run: (job) => run(job, settings) };
}
