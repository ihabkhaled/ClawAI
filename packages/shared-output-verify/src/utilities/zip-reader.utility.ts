import { promisify } from 'node:util';
import { crc32, inflateRaw } from 'node:zlib';

import { VerifyCheck } from '../verify-check.enum';
import { failed, overLimit } from '../verify-failure.error';
import type { VerifyLimits } from '../verify.types';
import { assertSafeNames } from './names.utility';

/**
 * A small, bounded ZIP reader for checking what we wrote, independent of the library that wrote it.
 * Every entry is inflated and its size and CRC compared. ZIP64 and encryption are refused: no output
 * of ours needs them.
 */
const inflate = promisify(inflateRaw);

// invariant(wire): ZIP record signatures and sizes (APPNOTE 4.3)
const END_SIGNATURE = 0x06_05_4b_50;
const CENTRAL_SIGNATURE = 0x02_01_4b_50;
const LOCAL_SIGNATURE = 0x04_03_4b_50;
const END_SIZE = 22;
const CENTRAL_SIZE = 46;
const LOCAL_SIZE = 30;
// invariant(wire): the longest comment a ZIP end record can carry
const MAX_COMMENT = 65_535;
const ZIP64_16 = 0xff_ff;
const ZIP64_32 = 0xff_ff_ff_ff;
const STORED = 0;
const DEFLATED = 8;
export const RATIO_FLOOR_BYTES = 1_048_576; // invariant(math): small repetitive XML compresses very well

export type ZipEntry = { name: string; data: Buffer };

type CentralRecord = {
  name: string;
  method: number;
  crc: number;
  packed: number;
  size: number;
  offset: number;
};

function corrupt(): never {
  throw failed(VerifyCheck.CORRUPT);
}

function findEnd(bytes: Buffer): number {
  const lowest = Math.max(0, bytes.length - END_SIZE - MAX_COMMENT);
  for (let at = bytes.length - END_SIZE; at >= lowest; at -= 1) {
    if (bytes.readUInt32LE(at) === END_SIGNATURE) {
      return at;
    }
  }
  return corrupt();
}

function centralRecords(bytes: Buffer, limits: VerifyLimits): CentralRecord[] {
  const end = findEnd(bytes);
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  if (count === ZIP64_16 || at === ZIP64_32) {
    corrupt();
  }
  if (count > limits.maxArchiveEntries) {
    throw overLimit(limits.maxArchiveEntries, count);
  }
  const records: CentralRecord[] = [];
  for (let index = 0; index < count; index += 1) {
    if (at + CENTRAL_SIZE > end || bytes.readUInt32LE(at) !== CENTRAL_SIGNATURE) {
      corrupt();
    }
    if ((bytes.readUInt16LE(at + 8) & 1) === 1) {
      throw failed(VerifyCheck.PROTECTED);
    }
    const nameEnd = at + CENTRAL_SIZE + bytes.readUInt16LE(at + 28);
    records.push({
      name: bytes.toString('utf-8', at + CENTRAL_SIZE, nameEnd),
      method: bytes.readUInt16LE(at + 10),
      crc: bytes.readUInt32LE(at + 16),
      packed: bytes.readUInt32LE(at + 20),
      size: bytes.readUInt32LE(at + 24),
      offset: bytes.readUInt32LE(at + 42),
    });
    at = nameEnd + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return records;
}

async function entryData(bytes: Buffer, record: CentralRecord): Promise<Buffer> {
  const { offset, packed, size, method } = record;
  if (offset + LOCAL_SIZE > bytes.length || bytes.readUInt32LE(offset) !== LOCAL_SIGNATURE) {
    corrupt();
  }
  const start =
    offset + LOCAL_SIZE + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
  if (start + packed > bytes.length || (method !== STORED && method !== DEFLATED)) {
    corrupt();
  }
  const raw = bytes.subarray(start, start + packed);
  const data = method === STORED ? raw : await inflate(raw, { maxOutputLength: Math.max(size, 1) });
  if (data.length !== size || crc32(data) !== record.crc) {
    corrupt();
  }
  return data;
}

/** Every file entry, fully read and checked. Directory entries are left out. */
export async function readZip(
  bytes: Buffer,
  limits: VerifyLimits,
  signal: AbortSignal,
): Promise<ZipEntry[]> {
  if (bytes.length < END_SIZE || bytes.toString('latin1', 0, 2) !== 'PK') {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
  const records = centralRecords(bytes, limits);
  assertSafeNames(records.map(({ name }) => name));
  const total = records.reduce((sum, record) => sum + record.size, 0);
  if (total > limits.maxExpandedBytes) {
    throw overLimit(limits.maxExpandedBytes, total, 'bytes');
  }
  if (total > RATIO_FLOOR_BYTES && total / bytes.length > limits.maxExpandRatio) {
    throw overLimit(limits.maxExpandRatio, Math.ceil(total / bytes.length));
  }
  const entries: ZipEntry[] = [];
  for (const record of records) {
    signal.throwIfAborted();
    const data = await entryData(bytes, record);
    if (!record.name.endsWith('/')) {
      entries.push({ name: record.name, data });
    }
  }
  return entries;
}
