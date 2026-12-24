import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';

import { FileErrorCode } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { runTool } from '../../core/process/run-tool.utility';
import type { ToolResult } from '../../core/types/process.types';
import {
  DISK_FULL_MESSAGE,
  LIST_ASSIGN,
  LIST_MODE,
  LIST_START,
  MEMORY_MESSAGE,
  SEVEN_ZIP_MAGIC,
  UNSUPPORTED_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
} from './archive.constants';
import { ArchiveEntryKind } from './archive.enum';
import { ArchiveError, corrupt, overLimit } from './archive.error';
import type { ArchiveEntry, PackedFile, ReadContext, SevenZipItem } from './archive.types';
import { assertSafeEntryName } from './entry-name.utility';
import { startsWith, tarCapBytes } from './read-tar.utility';
import { assertRatio, countEntry, stageEntry, tooManyBytes } from './stage.utility';

function failureOf(result: ToolResult, context: ReadContext, hasPassword: boolean): Error {
  if (result.status === ToolStatus.SPAWN_FAILED) {
    return new ArchiveError(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (result.status === ToolStatus.TIMED_OUT) {
    return new ArchiveError(FileErrorCode.TIMEOUT);
  }
  if (WRONG_PASSWORD_MESSAGE.test(result.stderr)) {
    return new ArchiveError(
      hasPassword ? FileErrorCode.WRONG_PASSWORD : FileErrorCode.PASSWORD_REQUIRED,
    );
  }
  if (DISK_FULL_MESSAGE.test(result.stderr)) {
    return new ArchiveError(FileErrorCode.BUSY);
  }
  if (MEMORY_MESSAGE.test(result.stderr)) {
    const { maxMemoryBytes } = context.limits;
    return overLimit('memoryBytes', maxMemoryBytes, maxMemoryBytes);
  }
  return UNSUPPORTED_MESSAGE.test(result.stderr)
    ? new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE)
    : corrupt();
}

/** 7-Zip asks for the password on its standard input, so it is in no argument and no file. */
export async function sevenZip(
  args: readonly string[],
  answers: string,
  options: { cwd: string; context: ReadContext; maxStdoutBytes?: number },
): Promise<Buffer> {
  const { cwd, context, maxStdoutBytes } = options;
  const result = await runTool(ExternalTool.SEVEN_ZIP, args, {
    cwd,
    timeoutMs: context.limits.timeoutMs,
    maxMemoryBytes: context.limits.maxMemoryBytes,
    maxFileBytes: tarCapBytes(context),
    signal: context.signal,
    stdin: answers,
    ...(maxStdoutBytes !== undefined && { maxStdoutBytes }),
  });
  if (result.status !== ToolStatus.OK) {
    throw failureOf(result, context, answers.trim() !== '');
  }
  return result.stdout;
}

function kindOf(attributes: string): ArchiveEntryKind {
  const mode = LIST_MODE.exec(attributes)?.[1];
  // Without a Unix mode there are only the Windows letters in front: D is a folder, L a link.
  const [letters = ''] = attributes.split(' ');
  if (mode === 'd' || letters.includes('D')) {
    return ArchiveEntryKind.DIRECTORY;
  }
  if (mode === 'l' || letters.includes('L')) {
    return ArchiveEntryKind.LINK;
  }
  return mode === undefined || mode === '-' ? ArchiveEntryKind.FILE : ArchiveEntryKind.SPECIAL;
}

/**
 * The `Name = value` lines of one entry. Only a line feed ends a line: 7-Zip never prints one inside a
 * name, but it does print a carriage return or U+2028, which must not start a field of its own.
 */
function fieldsOf(block: string): Map<string, string> {
  const lines = block.split(/\r?\n/u).filter((line) => line.includes(LIST_ASSIGN));
  return new Map(
    lines.map((line) => {
      const cut = line.indexOf(LIST_ASSIGN);
      return [line.slice(0, cut), line.slice(cut + LIST_ASSIGN.length)];
    }),
  );
}

/** The files of a `7zz l -slt` listing, in archive order; folders are left out. */
export function parseListing(text: string): SevenZipItem[] {
  const body = text.slice(text.indexOf(LIST_START) + LIST_START.length);
  return body
    .split(/\r?\n\r?\n/u)
    .map(fieldsOf)
    .filter((fields) => fields.has('Path') && fields.get('Folder') !== '+')
    .map((fields) => ({
      name: fields.get('Path') ?? '',
      size: Number(fields.get('Size')) || 0,
      crc: /^[\dA-F]{8}$/iu.test(fields.get('CRC') ?? '')
        ? Number.parseInt(fields.get('CRC') ?? '', 16)
        : null,
      kind: kindOf(fields.get('Attributes') ?? ''),
      encrypted: fields.get('Encrypted') === '+',
    }))
    .filter((item) => item.kind !== ArchiveEntryKind.DIRECTORY);
}

/**
 * The bytes of every file, in archive order. 7-Zip writes them all to its standard output, so no
 * name from the archive ever reaches the disk: equal names, `..` and links change nothing. A file
 * that turns out longer or shorter than the archive said makes the whole archive a damaged one.
 */
export async function unpackAll(
  file: string,
  type: '-t7z' | '-tzip',
  files: readonly PackedFile[],
  context: ReadContext,
): Promise<Buffer[]> {
  const total = files.reduce((sum, { size }) => sum + size, 0);
  if (context.totals.bytes + total > context.limits.maxOutputBytes) {
    throw tooManyBytes(context.totals.bytes + total, context);
  }
  const all = await sevenZip(
    ['x', '-so', '-bd', '-mmt=1', type, '--', file],
    `${context.password ?? ''}\n`,
    { cwd: context.stagingDir, context, maxStdoutBytes: total },
  );
  if (all.length !== total) {
    throw corrupt();
  }
  let start = 0;
  return files.map(({ size, crc }) => {
    const bytes = all.subarray(start, start + size);
    start += size;
    if (crc !== null && crc32(bytes) !== crc) {
      throw corrupt();
    }
    return bytes;
  });
}

/** Reads a 7z, locked or not. The listing is checked first: names, count and unpacked size. */
export async function readSevenZip(file: string, context: ReadContext): Promise<ArchiveEntry[]> {
  if (!(await startsWith(file, SEVEN_ZIP_MAGIC))) {
    throw corrupt();
  }
  const { password } = context;
  const text = await sevenZip(['l', '-slt', '-t7z', '--', file], `${password ?? ''}\n`, {
    cwd: context.stagingDir,
    context,
  });
  const items = parseListing(text.toString('utf8'));
  const names = items.map((item) => {
    countEntry(context);
    return assertSafeEntryName(item.name);
  });
  const total = items.reduce((sum, item) => sum + item.size, 0);
  assertRatio(total, (await stat(file)).size, context);
  const wanted = items.map(
    (item, index) => item.kind === ArchiveEntryKind.FILE && context.wants(index, item.name),
  );
  if (
    password === null &&
    items.some((item, index) => wanted.at(index) === true && item.encrypted)
  ) {
    throw new ArchiveError(FileErrorCode.PASSWORD_REQUIRED);
  }
  // A password is tried even for a listing: the caller learns now that it is the wrong one.
  const isOpened = wanted.includes(true) || (password !== null && items.length > 0);
  const contents = isOpened ? await unpackAll(file, '-t7z', items, context) : [];
  const entries: ArchiveEntry[] = [];
  for (const [index, { size, kind, encrypted }] of items.entries()) {
    const staged =
      wanted.at(index) === true
        ? await stageEntry(Readable.from([contents.at(index)]), index, context)
        : null;
    const isLocked = encrypted && password === null;
    entries.push({ name: names.at(index) ?? '', size, kind, encrypted: isLocked, ...staged });
  }
  return entries;
}
