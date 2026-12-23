import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

import tar, { type Header } from 'tar-stream';

import {
  GZIP_MAGIC,
  TAR_ENTRY_OVERHEAD_BYTES,
  TAR_HEADER_BYTES,
  TAR_MAGIC,
  TAR_MAGIC_OFFSET,
  TAR_SUM_BYTES,
  TAR_SUM_OFFSET,
  TAR_TRAILER_BYTES,
} from './archive.constants';
import { ArchiveEntryKind } from './archive.enum';
import { ArchiveError, corrupt } from './archive.error';
import type { ArchiveEntry, ReadContext } from './archive.types';
import { assertSafeEntryName } from './entry-name.utility';
import { decodeNames } from './name-encoding.utility';
import { assertRatio, capped, countEntry, stageEntry } from './stage.utility';

/** The largest tar a job may unpack to: its file bytes plus its headers. */
export function tarCapBytes(context: ReadContext): number {
  const { maxOutputBytes, maxEntries } = context.limits;
  return maxOutputBytes + maxEntries * TAR_ENTRY_OVERHEAD_BYTES + TAR_TRAILER_BYTES;
}

async function headOf(file: string, length: number): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export async function startsWith(file: string, magic: Buffer): Promise<boolean> {
  return (await headOf(file, magic.length)).equals(magic);
}

/** Tars of before 1988 (and `tar --format=v7`) have no magic, only the sum of their first header. */
async function isTar(file: string): Promise<boolean> {
  const head = await headOf(file, TAR_HEADER_BYTES);
  if (head.length < TAR_HEADER_BYTES) {
    return false;
  }
  if (head.toString('latin1', TAR_MAGIC_OFFSET).startsWith(TAR_MAGIC)) {
    return true;
  }
  const end = TAR_SUM_OFFSET + TAR_SUM_BYTES;
  const written = /^[ 0]*([0-7]+)[ \0]*$/u.exec(head.toString('latin1', TAR_SUM_OFFSET, end));
  // The sum counts its own field as spaces.
  head.fill(' ', TAR_SUM_OFFSET, end);
  const sum = head.reduce((total, byte) => total + byte, 0);
  return written !== null && Number.parseInt(written[1] ?? '', 8) === sum;
}

function kindOf(type: Header['type']): ArchiveEntryKind {
  if (type === 'file' || type === 'contiguous-file') {
    return ArchiveEntryKind.FILE;
  }
  if (type === 'directory') {
    return ArchiveEntryKind.DIRECTORY;
  }
  return type === 'symlink' || type === 'link' ? ArchiveEntryKind.LINK : ArchiveEntryKind.SPECIAL;
}

function nameOf(header: Header): string {
  // A pax path is already UTF-8; the header's own field was read byte for byte.
  const pax = header.pax as { path?: string } | null | undefined;
  return pax?.path === undefined
    ? (decodeNames([{ bytes: Buffer.from(header.name, 'latin1'), utf8: false }])[0] ?? '')
    : header.name;
}

async function collect(
  extract: tar.Extract,
  context: ReadContext,
  entries: ArchiveEntry[],
): Promise<void> {
  for await (const item of extract) {
    countEntry(context);
    const name = assertSafeEntryName(nameOf(item.header));
    const kind = kindOf(item.header.type);
    const index = entries.length;
    if (kind === ArchiveEntryKind.FILE && context.wants(index, name)) {
      const staged = await stageEntry(item as unknown as Readable, index, context);
      entries.push({ name, kind, encrypted: false, ...staged });
      continue;
    }
    if (kind !== ArchiveEntryKind.DIRECTORY) {
      entries.push({ name, kind, encrypted: false, size: item.header.size ?? 0 });
    }
    item.resume();
  }
}

/** Reads an uncompressed tar file. Links and devices are listed, never followed or created. */
export async function readPlainTar(file: string, context: ReadContext): Promise<ArchiveEntry[]> {
  // "Unknown" is a header without a signature; its sum is still checked.
  const options = { filenameEncoding: 'latin1', allowUnknownFormat: true };
  const extract = tar.extract(options as Parameters<typeof tar.extract>[0]);
  const entries: ArchiveEntry[] = [];
  let feedFailed = false;
  const feeding = pipeline(createReadStream(file), extract, { signal: context.signal }).catch(
    () => {
      feedFailed = true;
    },
  );
  try {
    await collect(extract, context, entries);
    await feeding;
  } catch (error: unknown) {
    extract.destroy();
    await feeding;
    throw error instanceof ArchiveError || context.signal.aborted ? error : corrupt();
  }
  if (feedFailed) {
    throw corrupt();
  }
  return entries;
}

async function gunzipTo(file: string, target: string, context: ReadContext): Promise<void> {
  try {
    await pipeline(
      createReadStream(file),
      createGunzip(),
      capped(tarCapBytes(context), context),
      createWriteStream(target),
      { signal: context.signal },
    );
  } catch (error: unknown) {
    throw error instanceof ArchiveError || context.signal.aborted ? error : corrupt();
  }
}

/** A gzip holds either a tar or one file; `singleName` names the latter. */
export async function readGzip(
  file: string,
  singleName: string,
  context: ReadContext,
): Promise<ArchiveEntry[]> {
  if (!(await startsWith(file, GZIP_MAGIC))) {
    throw corrupt();
  }
  const inner = path.join(context.stagingDir, 'inner.tar');
  await gunzipTo(file, inner, context);
  const size = (await stat(inner)).size;
  assertRatio(size, (await stat(file)).size, context);
  if (await isTar(inner)) {
    const entries = await readPlainTar(inner, context);
    await rm(inner, { force: true });
    return entries;
  }
  countEntry(context);
  const name = assertSafeEntryName(singleName);
  const entry = { name, size, kind: ArchiveEntryKind.FILE, encrypted: false };
  return context.wants(0, name)
    ? [{ ...entry, ...(await stageEntry(createReadStream(inner), 0, context)) }]
    : [entry];
}
