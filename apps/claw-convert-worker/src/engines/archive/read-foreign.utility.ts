import { link, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { runTool } from '../../core/process/run-tool.utility';
import {
  DISK_FULL_MESSAGE,
  ENCRYPTED_MESSAGE,
  RAR_MAGIC,
  UNSUPPORTED_MESSAGE,
} from './archive.constants';
import { ArchiveEntryKind } from './archive.enum';
import { ArchiveError, corrupt } from './archive.error';
import type { ArchiveEntry, RarFile, ReadContext } from './archive.types';
import { readRarFiles } from './rar-headers.utility';
import { readPlainTar, startsWith, tarCapBytes } from './read-tar.utility';
import { assertRatio, tooManyBytes } from './stage.utility';

/** Runs bsdtar on files the worker named; turns each way it can fail into one error. */
export async function bsdtarConvert(
  args: readonly string[],
  target: string,
  context: ReadContext,
): Promise<void> {
  const cap = tarCapBytes(context);
  const result = await runTool(ExternalTool.BSDTAR, args, {
    cwd: context.stagingDir,
    timeoutMs: context.limits.timeoutMs,
    maxMemoryBytes: context.limits.maxMemoryBytes,
    maxFileBytes: cap,
    signal: context.signal,
  });
  const written = await stat(target).then(
    (info) => info.size,
    () => 0,
  );
  if (written > cap || (result.status !== ToolStatus.OK && written === cap)) {
    throw tooManyBytes(written, context);
  }
  if (result.status === ToolStatus.OK) {
    return;
  }
  if (result.status === ToolStatus.SPAWN_FAILED) {
    throw new ArchiveError(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (result.status === ToolStatus.TIMED_OUT) {
    throw new ArchiveError(FileErrorCode.TIMEOUT);
  }
  if (ENCRYPTED_MESSAGE.test(result.stderr)) {
    throw new ArchiveError(FileErrorCode.PASSWORD_REQUIRED);
  }
  if (DISK_FULL_MESSAGE.test(result.stderr)) {
    throw new ArchiveError(FileErrorCode.BUSY);
  }
  throw UNSUPPORTED_MESSAGE.test(result.stderr)
    ? new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE)
    : corrupt();
}

/** What the headers promise against what came out: a file that differs is never handed back. */
function checkedEntry(entry: ArchiveEntry, promised: RarFile | undefined): ArchiveEntry {
  if (promised === undefined) {
    throw corrupt();
  }
  if (promised.encrypted) {
    const { name, size, kind } = entry;
    return { name, size, kind, encrypted: true };
  }
  // A copy came out empty; its bytes are the ones of its file, which is checked itself.
  const isChecked = entry.path !== undefined && promised.crc !== null && promised.copyOf === null;
  if (isChecked && entry.crc !== promised.crc) {
    throw corrupt();
  }
  return entry;
}

/** Where the bytes of each "same as that file" entry are; -1 when that file is not in the archive. */
function copySources(promised: readonly RarFile[]): ReadonlyMap<number, number> {
  const places = new Map<string, number>();
  for (const [index, { name, copyOf }] of promised.entries()) {
    if (copyOf === null) {
      places.set(name, index);
    }
  }
  return new Map(
    promised.flatMap(({ copyOf }, index): [number, number][] =>
      copyOf === null ? [] : [[index, places.get(copyOf) ?? -1]],
    ),
  );
}

/** A copy gets the bytes of its file: bsdtar hands it over empty, without a word. */
async function copied(
  { name }: ArchiveEntry,
  source: ArchiveEntry | undefined,
  index: number,
  context: ReadContext,
): Promise<ArchiveEntry> {
  if (source === undefined) {
    return { name, size: 0, kind: ArchiveEntryKind.LINK, encrypted: false };
  }
  if (source.path === undefined || !context.wants(index, name)) {
    return { ...source, name };
  }
  context.totals.bytes += source.size;
  if (context.totals.bytes > context.limits.maxOutputBytes) {
    throw tooManyBytes(context.totals.bytes, context);
  }
  const place = path.join(context.stagingDir, `copy${String(index)}`);
  await link(source.path, place);
  return { ...source, name, path: place };
}

/**
 * RAR: libarchive rewrites it as a tar stream (`@archive`), which is then read like any tar. Nothing
 * is extracted by name, and no name from the archive reaches a command line. The magic bytes are
 * checked first so libarchive cannot take the input for a format that reads other files.
 */
export async function readRar(file: string, context: ReadContext): Promise<ArchiveEntry[]> {
  if (!(await startsWith(file, RAR_MAGIC))) {
    throw corrupt();
  }
  const promised = await readRarFiles(file, context);
  if (promised.length > 0 && promised.every(({ encrypted }) => encrypted)) {
    throw new ArchiveError(FileErrorCode.PASSWORD_REQUIRED);
  }
  const target = path.join(context.stagingDir, 'converted.tar');
  await bsdtarConvert(['-c', '-f', target, '--format', 'pax', `@${file}`], target, context);
  assertRatio((await stat(target)).size, (await stat(file)).size, context);
  const sources = copySources(promised);
  const wantedCopies = [...sources].filter(([copy]) =>
    context.wants(copy, promised.at(copy)?.name ?? ''),
  );
  const needed = new Set(wantedCopies.map(([, source]) => source));
  const wants = (index: number, name: string): boolean =>
    context.wants(index, name) || needed.has(index);
  const entries = await readPlainTar(target, { ...context, wants });
  await rm(target, { force: true });
  if (entries.length !== promised.length) {
    throw corrupt();
  }
  const checked = entries.map((entry, index) => checkedEntry(entry, promised.at(index)));
  return Promise.all(
    checked.map((entry, index) => {
      const source = sources.get(index);
      return source === undefined
        ? entry
        : copied(entry, source < 0 ? undefined : checked.at(source), index, context);
    }),
  );
}
