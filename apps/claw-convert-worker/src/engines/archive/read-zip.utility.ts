import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';

import yauzl from 'yauzl';

import {
  UNIX_TYPE_DIRECTORY,
  UNIX_TYPE_FILE,
  UNIX_TYPE_LINK,
  UNIX_TYPE_MASK,
  ZIP_FLAG_ENCRYPTED,
  ZIP_FLAG_UTF8,
  ZIP_PLAIN_METHODS,
  ZIP_UNICODE_PATH_FIELD,
} from './archive.constants';
import { ArchiveEntryKind } from './archive.enum';
import { ArchiveError, corrupt } from './archive.error';
import type {
  ArchiveEntry,
  ListedZipEntry,
  ReadContext,
  StagedEntry,
  ZipMember,
} from './archive.types';
import { assertSafeEntryName } from './entry-name.utility';
import { decodeNames } from './name-encoding.utility';
import { unpackAll } from './seven-zip.utility';
import { assertRatio, countEntry, stageEntry, tooManyBytes } from './stage.utility';

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    // Names stay bytes: they are decoded and checked here, not by the library.
    yauzl.open(
      file,
      { lazyEntries: true, autoClose: false, decodeStrings: false },
      (error, zip) => {
        if (error || !zip) {
          reject(corrupt());
          return;
        }
        resolve(zip);
      },
    );
  });
}

function nameOf(entry: yauzl.Entry): ListedZipEntry['name'] {
  const unicode = entry.extraFields.find((field) => field.id === ZIP_UNICODE_PATH_FIELD);
  // Layout: version byte, CRC32 of the header name, UTF-8 name.
  if (unicode !== undefined && unicode.data.length > 5) {
    return { bytes: unicode.data.subarray(5), utf8: true };
  }
  const bytes = entry.fileName as unknown as Buffer;
  return { bytes, utf8: (entry.generalPurposeBitFlag & ZIP_FLAG_UTF8) !== 0 };
}

function listZip(zip: yauzl.ZipFile, context: ReadContext): Promise<ListedZipEntry[]> {
  return new Promise((resolve, reject) => {
    const listed: ListedZipEntry[] = [];
    zip.on('entry', (raw: yauzl.Entry) => {
      try {
        countEntry(context);
        listed.push({ raw, name: nameOf(raw) });
        zip.readEntry();
      } catch (error: unknown) {
        reject(error instanceof Error ? error : corrupt());
      }
    });
    zip.on('end', () => {
      resolve(listed);
    });
    zip.on('error', () => {
      reject(corrupt());
    });
    zip.readEntry();
  });
}

function kindOf(entry: yauzl.Entry, name: string): ArchiveEntryKind {
  const type = (entry.externalFileAttributes >>> 16) & UNIX_TYPE_MASK;
  if (name.endsWith('/') || type === UNIX_TYPE_DIRECTORY) {
    return ArchiveEntryKind.DIRECTORY;
  }
  if (type === UNIX_TYPE_LINK) {
    return ArchiveEntryKind.LINK;
  }
  return type === 0 || type === UNIX_TYPE_FILE ? ArchiveEntryKind.FILE : ArchiveEntryKind.SPECIAL;
}

function openEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        // The method is one that is read, so the entry's own header is damaged.
        reject(corrupt());
        return;
      }
      resolve(stream);
    });
  });
}

/** yauzl checks sizes but not checksums, so a damaged file would be packed again as a healthy one. */
async function* checked(source: Readable, expected: number): AsyncGenerator<Buffer> {
  let sum = 0;
  for await (const chunk of source as AsyncIterable<Buffer>) {
    sum = crc32(chunk, sum);
    yield chunk;
  }
  if (sum !== expected) {
    throw corrupt();
  }
}

async function stageZipEntry(
  zip: yauzl.ZipFile,
  raw: yauzl.Entry,
  index: number,
  context: ReadContext,
): Promise<StagedEntry> {
  if (raw.uncompressedSize > context.limits.maxOutputBytes - context.totals.bytes) {
    throw tooManyBytes(context.totals.bytes + raw.uncompressedSize, context);
  }
  try {
    const source = Readable.from(checked(await openEntry(zip, raw), raw.crc32));
    return await stageEntry(source, index, context);
  } catch (error: unknown) {
    throw error instanceof ArchiveError || context.signal.aborted ? error : corrupt();
  }
}

function filesOf(listed: readonly ListedZipEntry[]): ZipMember[] {
  const names = decodeNames(listed.map((item) => item.name)).map(assertSafeEntryName);
  return listed
    .map((item, position) => {
      const name = names.at(position) ?? '';
      return { raw: item.raw, name, kind: kindOf(item.raw, name) };
    })
    .filter((item) => item.kind !== ArchiveEntryKind.DIRECTORY);
}

function isLocked(raw: yauzl.Entry): boolean {
  return (raw.generalPurposeBitFlag & ZIP_FLAG_ENCRYPTED) !== 0;
}

/**
 * Whether 7-Zip must unpack it: some file has a password, which is tried even for a listing, or a
 * wanted one has a method only 7-Zip reads (Windows writes Deflate64 for large files).
 */
function needsSevenZip(files: readonly ZipMember[], context: ReadContext): boolean {
  return files.some(({ raw, name, kind }, index) =>
    isLocked(raw)
      ? context.password !== null
      : kind === ArchiveEntryKind.FILE &&
        !ZIP_PLAIN_METHODS.has(raw.compressionMethod) &&
        context.wants(index, name),
  );
}

/** The bytes of all files, or null when they are read one by one. */
async function unpacked(
  file: string,
  files: readonly ZipMember[],
  context: ReadContext,
): Promise<Buffer[] | null> {
  if (!needsSevenZip(files, context)) {
    return null;
  }
  const packed = files.map(({ raw }) => ({
    size: raw.uncompressedSize,
    // WinZip's AES leaves the checksum out, because it would say something about the content.
    crc: raw.crc32 === 0 ? null : raw.crc32,
  }));
  return unpackAll(file, '-tzip', packed, context);
}

/** Reads the table of contents, then stages only the wanted files. */
export async function readZip(file: string, context: ReadContext): Promise<ArchiveEntry[]> {
  const zip = await openZip(file);
  try {
    const files = filesOf(await listZip(zip, context));
    const declared = files.reduce((sum, item) => sum + item.raw.uncompressedSize, 0);
    const packed = files.reduce((sum, item) => sum + item.raw.compressedSize, 0);
    assertRatio(declared, packed, context);
    const contents = await unpacked(file, files, context);
    const entries: ArchiveEntry[] = [];
    for (const [index, { raw, name, kind }] of files.entries()) {
      const encrypted = isLocked(raw) && context.password === null;
      const isWanted = kind === ArchiveEntryKind.FILE && !encrypted && context.wants(index, name);
      const read = (): Promise<StagedEntry> =>
        contents === null
          ? stageZipEntry(zip, raw, index, context)
          : stageEntry(Readable.from([contents.at(index)]), index, context);
      const staged = isWanted ? await read() : null;
      entries.push({ name, kind, encrypted, size: raw.uncompressedSize, ...staged });
    }
    return entries;
  } finally {
    zip.close();
  }
}
