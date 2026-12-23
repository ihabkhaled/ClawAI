import { createGunzip } from 'node:zlib';

import { assertHolds, assertIntact, assertType } from '../utilities/facts.utility';
import { assertSafeNames } from '../utilities/names.utility';
import { byteSlices } from '../utilities/turn.utility';
import { RATIO_FLOOR_BYTES } from '../utilities/zip-reader.utility';
import { overLimit } from '../verify-failure.error';
import type {
  OutputFacts,
  StructureContext,
  StructureVerifier,
  VerifyLimits,
} from '../verify.types';

const BLOCK = 512; // invariant(wire): a tar file is made of blocks of this size
const CHECKSUM_AT = 148; // invariant(wire): where a header keeps its own checksum
const LONGEST_NAME = 65_536; // invariant(security): a longer stored path is an attack, not a name

type TarHeader = { name: string; size: number; type: string };

/** Takes exact pieces out of a stream, so an archive is never held unpacked. */
class PieceReader {
  private held: Buffer = Buffer.alloc(0);
  private total = 0;

  constructor(
    private readonly source: AsyncIterator<Buffer>,
    private readonly maxBytes: number,
  ) {}

  /** At most `size` bytes; fewer only at the end. */
  private async some(size: number): Promise<Buffer> {
    if (this.held.length === 0) {
      const next = await this.source.next();
      this.held = next.done === true ? Buffer.alloc(0) : next.value;
      this.total += this.held.length;
      if (this.total > this.maxBytes) {
        throw overLimit(this.maxBytes, this.total, 'bytes');
      }
    }
    const piece = this.held.subarray(0, size);
    this.held = this.held.subarray(piece.length);
    return piece;
  }

  async take(size: number): Promise<Buffer> {
    const pieces: Buffer[] = [];
    await this.pass(size, (piece) => pieces.push(piece));
    return Buffer.concat(pieces);
  }

  async pass(size: number, onPiece?: (piece: Buffer) => void): Promise<void> {
    for (let left = size; left > 0;) {
      const piece = await this.some(left);
      assertIntact(piece.length > 0);
      onPiece?.(piece);
      left -= piece.length;
    }
  }
}

const textAt = (block: Buffer, from: number, to: number): string =>
  block.toString('utf-8', from, to).split('\0')[0] ?? '';

/** A size in octal, or in base 256 when it does not fit. */
function numberAt(block: Buffer, from: number, to: number): number {
  return block.readUInt8(from) >= 0x80
    ? block.readUIntBE(to - 6, 6)
    : Number.parseInt(textAt(block, from, to).trim() || '0', 8);
}

function readHeader(block: Buffer): TarHeader {
  // The checksum counts its own eight bytes as spaces.
  const sum = block.reduce(
    (total, byte, at) => total + (at >= CHECKSUM_AT && at < CHECKSUM_AT + 8 ? 32 : byte),
    0,
  );
  assertIntact(sum === numberAt(block, CHECKSUM_AT, CHECKSUM_AT + 8));
  const prefix = textAt(block, 257, 263).startsWith('ustar') ? textAt(block, 345, 500) : '';
  const name = textAt(block, 0, 100);
  return {
    name: prefix === '' ? name : `${prefix}/${name}`,
    size: numberAt(block, 124, 136),
    type: String.fromCharCode(block.readUInt8(156)),
  };
}

/** `length key=value` lines of a pax header. */
function paxFields(bytes: Buffer): Map<string, string> {
  const fields = new Map<string, string>();
  for (let at = 0; at < bytes.length;) {
    const length = Number.parseInt(bytes.toString('latin1', at, at + 8), 10);
    assertIntact(length > 0);
    const line = bytes.toString('utf-8', at, at + length - 1);
    const [key = '', ...value] = line.slice(line.indexOf(' ') + 1).split('=');
    fields.set(key, value.join('='));
    at += length;
  }
  return fields;
}

const padded = (size: number): number => Math.ceil(size / BLOCK) * BLOCK;

/** Every header checked against its checksum and every entry there in full, up to the end mark. */
async function readTar(source: AsyncIterator<Buffer>, limits: VerifyLimits): Promise<OutputFacts> {
  const reader = new PieceReader(source, limits.maxExpandedBytes);
  const names: string[] = [];
  let hasContent = false;
  let long = new Map<string, string>();
  for (let block = await reader.take(BLOCK); block.some((byte) => byte !== 0);) {
    const header = readHeader(block);
    if (['x', 'L', 'g'].includes(header.type)) {
      assertIntact(header.size <= LONGEST_NAME);
      const body = (await reader.take(padded(header.size))).subarray(0, header.size);
      if (header.type !== 'g') {
        long =
          header.type === 'L' ? new Map([['path', textAt(body, 0, body.length)]]) : paxFields(body);
      }
    } else {
      // We pack files and folders only: a link or a device has no place in what we made.
      assertIntact(['0', '\0', '5'].includes(header.type));
      const size = Number(long.get('size') ?? header.size);
      names.push((long.get('path') ?? header.name).replace(/\/$/u, ''));
      if (names.length > limits.maxArchiveEntries) {
        throw overLimit(limits.maxArchiveEntries, names.length);
      }
      hasContent ||= size > 0;
      await reader.pass(padded(size));
      long = new Map();
    }
    block = await reader.take(BLOCK);
  }
  assertSafeNames(names);
  assertHolds(hasContent);
  return { text: '', hasVisual: true, entries: names };
}

export const verifyTar: StructureVerifier = async (bytes, { limits, signal }) => {
  assertType(bytes.length >= BLOCK && bytes.toString('latin1', 257, 262) === 'ustar');
  return readTar(byteSlices(bytes, signal), limits);
};

/** The unpacked bytes; a cut-off or changed file fails its own checksum at the end. */
async function* unpacked(
  bytes: Buffer,
  { limits, signal }: StructureContext,
): AsyncGenerator<Buffer> {
  const gunzip = createGunzip();
  signal.addEventListener('abort', () => gunzip.destroy(), { once: true });
  gunzip.end(bytes);
  let total = 0;
  for await (const piece of gunzip as AsyncIterable<Buffer>) {
    total += piece.length;
    const ratio = Math.ceil(total / bytes.length);
    if (total > RATIO_FLOOR_BYTES && ratio > limits.maxExpandRatio) {
      throw overLimit(limits.maxExpandRatio, ratio);
    }
    yield piece;
  }
}

export const verifyTarGz: StructureVerifier = async (bytes, context) => {
  assertType(bytes.readUInt16BE(0) === 0x1f_8b);
  const pieces = unpacked(bytes, context);
  try {
    const facts = await readTar(pieces, context.limits);
    // Read to the end: the checksum of the whole comes last.
    for await (const _rest of pieces) {
      context.signal.throwIfAborted();
    }
    return facts;
  } finally {
    // Closes the stream when the archive was refused half way.
    await pieces.return(undefined);
  }
};
