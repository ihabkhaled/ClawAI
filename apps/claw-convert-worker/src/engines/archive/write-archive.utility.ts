import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

import { FileErrorCode, FileFormat } from '@claw/shared-types';
import tar from 'tar-stream';
import yazl from 'yazl';

import { OUTPUT_FILE_MODE, UNIX_TYPE_FILE } from './archive.constants';
import { ArchiveError } from './archive.error';
import type { PackItem, ReadContext } from './archive.types';
import { readArchive } from './read-archive.utility';
import { bsdtarConvert } from './read-foreign.utility';

async function writeZip(
  items: readonly PackItem[],
  target: string,
  level: number,
  signal: AbortSignal,
): Promise<void> {
  const zip = new yazl.ZipFile();
  const failed = new Promise<never>((_resolve, reject) => {
    zip.once('error', reject);
  });
  const written = pipeline(zip.outputStream, createWriteStream(target), { signal });
  const mtime = new Date();
  for (const item of items) {
    zip.addFile(item.path, item.name, {
      mtime,
      mode: UNIX_TYPE_FILE | OUTPUT_FILE_MODE,
      compressionLevel: level,
    });
  }
  zip.end();
  await Promise.race([written, failed]);
}

async function addTarEntry(pack: tar.Pack, item: PackItem, mtime: Date): Promise<void> {
  const header = { name: item.name, size: item.size, mode: OUTPUT_FILE_MODE, mtime };
  await pipeline(createReadStream(item.path), pack.entry({ ...header, type: 'file' }));
}

async function writeTar(
  items: readonly PackItem[],
  target: string,
  gzipLevel: number | null,
  signal: AbortSignal,
): Promise<void> {
  const pack = tar.pack();
  const sink = createWriteStream(target);
  const written =
    gzipLevel === null
      ? pipeline(pack, sink, { signal })
      : pipeline(pack, createGzip({ level: gzipLevel }), sink, { signal });
  const mtime = new Date();
  const feed = async (): Promise<void> => {
    for (const item of items) {
      await addTarEntry(pack, item, mtime);
    }
    pack.finalize();
  };
  await Promise.all([written, feed()]);
}

async function writeSevenZip(
  items: readonly PackItem[],
  target: string,
  level: number,
  context: ReadContext,
): Promise<void> {
  const staged = path.join(context.stagingDir, 'pack.tar');
  await writeTar(items, staged, null, context.signal);
  const option = `7zip:compression-level=${String(level)}`;
  await bsdtarConvert(
    ['-c', '-f', target, '--format', '7zip', '--options', option, `@${staged}`],
    target,
    context,
  );
  await rm(staged, { force: true });
}

export function writeArchive(
  format: FileFormat,
  items: readonly PackItem[],
  target: string,
  level: number,
  context: ReadContext,
): Promise<void> {
  if (format === FileFormat.ZIP) {
    return writeZip(items, target, level, context.signal);
  }
  if (format === FileFormat.SEVEN_Z) {
    return writeSevenZip(items, target, level, context);
  }
  return writeTar(items, target, format === FileFormat.TAR_GZ ? level : null, context.signal);
}

/** Reopens the output and compares every name and byte hash with what was meant to go in. */
export async function verifyArchive(
  format: FileFormat,
  items: readonly PackItem[],
  target: string,
  context: ReadContext,
): Promise<void> {
  const stagingDir = path.join(context.stagingDir, 'verify');
  await mkdir(stagingDir);
  const found = await readArchive(target, format, '', {
    ...context,
    stagingDir,
    keep: false,
    wants: () => true,
    totals: { entries: 0, bytes: 0 },
    // Our own output: a very compressible file of the user's is not a bomb.
    maxCompressionRatio: Number.MAX_SAFE_INTEGER,
  });
  const actual = new Map(found.map((entry) => [entry.name, entry.sha256]));
  const same =
    actual.size === items.length && items.every((item) => actual.get(item.name) === item.sha256);
  if (!same) {
    throw new ArchiveError(FileErrorCode.VERIFY_FAILED, { check: 'entries' });
  }
}
