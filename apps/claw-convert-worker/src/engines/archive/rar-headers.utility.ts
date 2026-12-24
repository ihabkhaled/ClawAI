import { type FileHandle, open, stat } from 'node:fs/promises';

import { FileErrorCode } from '@claw/shared-types';

import {
  RAR4_END_BLOCK,
  RAR4_FILE_BLOCK,
  RAR4_START,
  RAR5_ENCRYPTION_RECORD,
  RAR5_END_BLOCK,
  RAR5_FILE_BLOCK,
  RAR5_FILE_COPY,
  RAR5_HIDDEN_LIST,
  RAR5_MARK,
  RAR5_REDIRECTION_RECORD,
  RAR5_START,
  RAR5_SYMLINKS,
  RAR_EXTRA_BLOCKS,
  RAR_HEADER_BYTES,
} from './archive.constants';
import { ArchiveError, corrupt, overLimit } from './archive.error';
import type { RarBlock, RarExtras, RarFile, ReadContext } from './archive.types';

// bsdtar unpacks a RAR but says nothing when a file is locked or its checksum is wrong, so the
// headers are read here as well. Layouts: the RAR 5.0 archive format note, and unrar's headers.hpp.

function splitVolume(): ArchiveError {
  return new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE);
}

/** Reads the fields of one header in order; running off its end means a damaged archive. */
class Fields {
  constructor(
    private readonly bytes: Buffer,
    public at = 0,
  ) {}

  uint(size: 1 | 2 | 4): number {
    if (this.at + size > this.bytes.length) {
      throw corrupt();
    }
    const value = this.bytes.readUIntLE(this.at, size);
    this.at += size;
    return value;
  }

  /** RAR 5: seven bits a byte, the lowest first; the top bit says another byte follows. */
  variable(): number {
    let value = 0;
    for (let place = 1; place <= Number.MAX_SAFE_INTEGER; place *= 128) {
      const byte = this.uint(1);
      value += (byte % 128) * place;
      if (byte < 128) {
        return value;
      }
    }
    throw corrupt();
  }

  text(size: number): string {
    if (this.at + size > this.bytes.length) {
      throw corrupt();
    }
    const value = this.bytes.toString('utf8', this.at, this.at + size);
    this.at += size;
    return value;
  }
}

function extrasOf(bytes: Buffer, start: number, end: number): RarExtras {
  const fields = new Fields(bytes, start);
  const found: RarExtras = { encrypted: false, copyOf: null, isSymlink: false };
  while (fields.at < end) {
    const size = fields.variable();
    const next = fields.at + size;
    const type = fields.variable();
    if (type === RAR5_ENCRYPTION_RECORD) {
      found.encrypted = true;
    }
    if (type === RAR5_REDIRECTION_RECORD) {
      const kind = fields.variable();
      fields.variable();
      found.isSymlink = RAR5_SYMLINKS.has(kind);
      found.copyOf = kind === RAR5_FILE_COPY ? fields.text(fields.variable()) : null;
    }
    fields.at = next;
  }
  return found;
}

function fileOf5(fields: Fields, extras: RarExtras): RarFile | null {
  const flags = fields.variable();
  fields.variable();
  fields.variable();
  if ((flags & 0x2) !== 0) {
    fields.uint(4);
  }
  const crc = (flags & 0x4) === 0 ? null : fields.uint(4);
  // The compression and the operating system come before the name.
  fields.variable();
  fields.variable();
  const name = fields.text(fields.variable());
  const { encrypted, copyOf, isSymlink } = extras;
  // A link to a folder is flagged as a folder, but bsdtar lists it as the link it is.
  const isFolder = (flags & 0x1) !== 0 && !isSymlink;
  return isFolder ? null : { name, crc, encrypted, copyOf };
}

function block5(bytes: Buffer, position: number): RarBlock {
  const fields = new Fields(bytes);
  fields.uint(4);
  const size = fields.variable();
  const end = fields.at + size;
  const type = fields.variable();
  if (type === RAR5_HIDDEN_LIST) {
    throw new ArchiveError(FileErrorCode.PASSWORD_REQUIRED);
  }
  const flags = fields.variable();
  const extra = (flags & 0x1) === 0 ? 0 : fields.variable();
  const data = (flags & 0x2) === 0 ? 0 : fields.variable();
  if (extra > size) {
    throw corrupt();
  }
  if (type === RAR5_FILE_BLOCK && (flags & 0x18) !== 0) {
    throw splitVolume();
  }
  const file = type === RAR5_FILE_BLOCK ? fileOf5(fields, extrasOf(bytes, end - extra, end)) : null;
  return { end: position + end + data, isLast: type === RAR5_END_BLOCK, file };
}

function fileOf4(fields: Fields, flags: number): RarFile | null {
  if ((flags & 0x3) !== 0) {
    throw splitVolume();
  }
  fields.uint(4);
  fields.uint(1);
  const crc = fields.uint(4);
  const isFolder = (flags & 0xe0) === 0xe0;
  // Nothing in a RAR 4 points at another file, so its name is not needed.
  return isFolder ? null : { name: '', crc, encrypted: (flags & 0x4) !== 0, copyOf: null };
}

function block4(bytes: Buffer, position: number): RarBlock {
  const fields = new Fields(bytes, 2);
  const type = fields.uint(1);
  const flags = fields.uint(2);
  const size = fields.uint(2);
  if (type < 0x72 || type > RAR4_END_BLOCK || size < 7) {
    throw corrupt();
  }
  if (type === 0x73 && (flags & 0x80) !== 0) {
    throw new ArchiveError(FileErrorCode.PASSWORD_REQUIRED);
  }
  const packed = (flags & 0x8000) === 0 ? 0 : fields.uint(4);
  const file = type === RAR4_FILE_BLOCK ? fileOf4(fields, flags) : null;
  // Above 4 GB the high half of the packed size follows at byte 32; no job may be that large.
  return { end: position + size + packed, isLast: type === RAR4_END_BLOCK, file };
}

async function chunkAt(handle: FileHandle, position: number): Promise<Buffer> {
  const target = Buffer.alloc(RAR_HEADER_BYTES);
  const { bytesRead } = await handle.read(target, 0, RAR_HEADER_BYTES, position);
  return target.subarray(0, bytesRead);
}

/** Every file of the archive in its order (folders left out), with what its header promises. */
export async function readRarFiles(file: string, context: ReadContext): Promise<RarFile[]> {
  const total = (await stat(file)).size;
  const handle = await open(file, 'r');
  try {
    const isFive = (await chunkAt(handle, 0))[RAR4_START - 1] === RAR5_MARK;
    const files: RarFile[] = [];
    const maxBlocks = context.limits.maxEntries + RAR_EXTRA_BLOCKS;
    let position = isFive ? RAR5_START : RAR4_START;
    for (let blocks = 1; position < total; blocks += 1) {
      context.signal.throwIfAborted();
      if (blocks > maxBlocks) {
        throw overLimit('entries', blocks, context.limits.maxEntries);
      }
      const bytes = await chunkAt(handle, position);
      const block = isFive ? block5(bytes, position) : block4(bytes, position);
      if (block.end > total) {
        throw corrupt();
      }
      files.push(...(block.file === null ? [] : [block.file]));
      if (block.isLast) {
        return files;
      }
      position = block.end;
    }
    // RAR 5 always writes an end block; early RAR 4 programs did not.
    if (isFive) {
      throw corrupt();
    }
    return files;
  } finally {
    await handle.close();
  }
}
