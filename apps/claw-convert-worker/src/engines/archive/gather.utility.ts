import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import {
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  resolveFileFormat,
} from '@claw/shared-types';
import { fileTypeFromFile } from 'file-type';

import { SNIFFED_FORMATS } from '../../core/constants/sniff.constants';
import { ZIP_CONTAINER_FORMATS } from './archive.constants';
import { ArchiveEntryKind } from './archive.enum';
import { ArchiveError } from './archive.error';
import type {
  ArchiveEntry,
  ArchivePlan,
  Gathered,
  PackItem,
  ReadContext,
  SkippedCounts,
} from './archive.types';
import { decodeNames } from './name-encoding.utility';
import { isArchiveInput } from './plan.utility';
import { readArchive } from './read-archive.utility';
import { countEntry, tooManyBytes } from './stage.utility';

function baseName(name: string): string {
  return name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
}

/** The original name gzip stored in its header, or '' when there is none. */
async function storedGzipName(file: string): Promise<string> {
  // invariant(wire): RFC 1952 header length, and the flag bits for the extra field and the name
  const [headerBytes, extraFlag, nameFlag] = [10, 0x4, 0x8];
  // invariant(security): how far into the file the name is looked for
  const scanBytes = 4096;
  const handle = await open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(scanBytes), 0, scanBytes, 0);
    const head = buffer.subarray(0, bytesRead);
    if (head.length < headerBytes + 2 || (head.readUInt8(3) & nameFlag) === 0) {
      return '';
    }
    const extra = (head.readUInt8(3) & extraFlag) !== 0;
    const start = headerBytes + (extra ? 2 + head.readUInt16LE(headerBytes) : 0);
    const end = head.indexOf(0, start);
    const bytes = head.subarray(start, Math.max(start, end));
    const name = baseName(decodeNames([{ bytes, utf8: false }])[0] ?? '');
    return /[^.\s]/u.test(name) ? name : '';
  } finally {
    await handle.close();
  }
}

/** The name of the one file inside a plain `.gz`, or '' when nobody recorded one. */
async function gzipMemberName(input: FileJobInput): Promise<string> {
  const name = baseName(input.name ?? '');
  return name.toLowerCase().endsWith('.gz') && name.length > 3
    ? name.slice(0, -3)
    : storedGzipName(input.path);
}

/** Whether the bytes read as text: no control characters, or a UTF-16 mark; never a program. */
async function looksLikeText(file: string): Promise<boolean> {
  if ((await fileTypeFromFile(file).catch(() => null))?.ext === 'exe') {
    return false;
  }
  let first = true;
  for await (const chunk of createReadStream(file) as AsyncIterable<Buffer>) {
    if (first && ['fffe', 'feff'].includes(chunk.subarray(0, 2).toString('hex'))) {
      return true;
    }
    first = false;
    // Tab, line breaks, form feed and escape are the only control bytes text files carry.
    if (chunk.some((byte) => byte < 9 || byte === 11 || (byte > 13 && byte < 32 && byte !== 27))) {
      return false;
    }
  }
  return true;
}

/** Whether a file without a telling name really is of this format. */
export async function contentIs(file: string, format: FileFormat): Promise<boolean> {
  const accepted = SNIFFED_FORMATS.get(format);
  if (accepted === undefined) {
    return looksLikeText(file);
  }
  const detected = await fileTypeFromFile(file).catch(() => null);
  return detected !== null && detected !== undefined && accepted.includes(detected.ext);
}

/** Names a file nobody named after what it holds, never after what the job wants to make. */
async function nameByContent(file: string, textFormat: FileFormat): Promise<string> {
  const detected = resolveFileFormat((await fileTypeFromFile(file).catch(() => null))?.ext ?? '');
  const isText = await looksLikeText(file);
  if (isText && textFormat !== FileFormat.TXT) {
    return `content.${textFormat}`;
  }
  return `content.${detected ?? (isText ? FileFormat.TXT : 'bin')}`;
}

export function extensionFormat(name: string): ReturnType<typeof resolveFileFormat> {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? null : resolveFileFormat(name.slice(dot + 1));
}

/** `textFormat`: what a text inside a plain `.gz` is called when no name says it. */
export async function openInput(
  job: FileJob,
  index: number,
  context: ReadContext,
  textFormat: FileFormat = FileFormat.TXT,
): Promise<ArchiveEntry[]> {
  const input = job.inputs.at(index) as FileJobInput;
  const stagingDir = path.join(context.stagingDir, `in${String(index)}`);
  await mkdir(stagingDir);
  const known = input.format === FileFormat.GZ ? await gzipMemberName(input) : '';
  const unnamed = randomUUID();
  const entries = await readArchive(input.path, input.format, known || unnamed, {
    ...context,
    stagingDir,
    // A file nobody named is always looked at: its bytes give it its name.
    wants: (position, name) => name === unnamed || context.wants(position, name),
  });
  return Promise.all(
    entries.map(async (entry) =>
      entry.name === unnamed && entry.path !== undefined
        ? { ...entry, name: await nameByContent(entry.path, textFormat) }
        : entry,
    ),
  );
}

async function looseItem(
  input: FileJobInput,
  index: number,
  context: ReadContext,
): Promise<PackItem> {
  countEntry(context);
  context.totals.bytes += input.bytes;
  if (context.totals.bytes > context.limits.maxOutputBytes) {
    throw tooManyBytes(context.totals.bytes, context);
  }
  const hash = createHash('sha256');
  await pipeline(createReadStream(input.path), hash, { signal: context.signal });
  const fallback = `file-${String(index + 1)}.${input.format}`;
  return {
    name: baseName(input.name ?? '') || fallback,
    path: input.path,
    size: input.bytes,
    sha256: hash.digest('hex'),
  };
}

/** The chosen files of one opened archive, and a count of what could not be taken. */
export function takeEntries(
  entries: readonly ArchiveEntry[],
  wanted: (index: number, name: string) => boolean,
): { taken: ArchiveEntry[]; skipped: SkippedCounts } {
  const taken: ArchiveEntry[] = [];
  const skipped: SkippedCounts = { links: 0, special: 0, encrypted: 0, empty: 0 };
  for (const [index, entry] of entries.entries()) {
    if (!wanted(index, entry.name)) {
      continue;
    }
    if (entry.kind === ArchiveEntryKind.LINK) {
      skipped.links += 1;
    } else if (entry.kind === ArchiveEntryKind.SPECIAL) {
      skipped.special += 1;
    } else if (entry.encrypted) {
      skipped.encrypted += 1;
    } else {
      taken.push(entry);
    }
  }
  return { taken, skipped };
}

export function assertPositionsExist(plan: ArchivePlan, count: number): void {
  if (plan.entries !== null && [...plan.entries].some((position) => position > count)) {
    throw new ArchiveError(FileErrorCode.SOURCE_MISSING);
  }
}

export function assertSomething(count: number, skipped: Iterable<SkippedCounts>): void {
  if (count > 0) {
    return;
  }
  const locked = [...skipped].some((counts) => counts.encrypted > 0);
  throw new ArchiveError(locked ? FileErrorCode.PASSWORD_REQUIRED : FileErrorCode.SOURCE_MISSING);
}

/** Whether this input is opened (its contents packed) rather than packed as the file it is. */
function opens(job: FileJob, plan: ArchivePlan, index: number): boolean {
  const format = job.inputs.at(index)?.format;
  if (format === undefined) {
    return false;
  }
  if (plan.entries !== null) {
    return isArchiveInput(format) || ZIP_CONTAINER_FORMATS.has(format);
  }
  return isArchiveInput(format) && (plan.merge || job.inputs.length === 1);
}

/** Everything that goes into a new archive, from loose files and opened archives. */
export async function gather(
  job: FileJob,
  plan: ArchivePlan,
  context: ReadContext,
): Promise<Gathered> {
  const items: PackItem[] = [];
  const skipped = new Map<number, SkippedCounts>();
  const wanted = (index: number): boolean => plan.entries?.has(index + 1) ?? true;
  for (const index of plan.order) {
    const input = job.inputs.at(index) as FileJobInput;
    if (!opens(job, plan, index)) {
      if (plan.entries !== null) {
        throw new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE);
      }
      items.push(await looseItem(input, index, context));
      continue;
    }
    const entries = await openInput(job, index, { ...context, wants: wanted });
    assertPositionsExist(plan, entries.length);
    const result = takeEntries(entries, wanted);
    skipped.set(index, result.skipped);
    for (const { name, path: file = '', size, sha256 = '' } of result.taken) {
      items.push({ name, path: file, size, sha256 });
    }
  }
  assertSomething(items.length, skipped.values());
  return { items, skipped };
}
