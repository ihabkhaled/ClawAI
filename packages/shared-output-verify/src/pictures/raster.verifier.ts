import { assertHolds, assertIntact, assertType, pictureFacts } from '../utilities/facts.utility';
import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import type { StructureVerifier } from '../verify.types';

// invariant(wire): the marker codes of ITU T.81 (JPEG)
const JPEG = { START: 0xd8, END: 0xd9, SCAN: 0xda, RESTART: 0xd0, RESTART_LAST: 0xd7 } as const;
/** Start of frame, without the codes in that range that mean something else. */
const isFrame = (code: number): boolean =>
  code >= 0xc0 && code <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(code);

/** The offset of the first real marker in the coded data of a scan. */
function endOfScan(bytes: Buffer, from: number): number {
  let at = bytes.indexOf(0xff, from);
  while (at !== -1) {
    const next = bytes.readUInt8(at + 1);
    const isData = next === 0 || (next >= JPEG.RESTART && next <= JPEG.RESTART_LAST);
    if (!isData && next !== 0xff) {
      return at;
    }
    at = bytes.indexOf(0xff, at + (isData ? 2 : 1));
  }
  return -1;
}

/** Every segment walked from the start marker to an end marker that is the end of the file. */
export const verifyJpeg: StructureVerifier = async (bytes) => {
  assertType(bytes.readUInt16BE(0) === 0xff_d8);
  let at = 2;
  let size: readonly [number, number] = [0, 0];
  let scans = 0;
  while (at < bytes.length) {
    assertIntact(at !== -1 && bytes.readUInt8(at) === 0xff);
    const code = bytes.readUInt8(at + 1);
    if (code === JPEG.END) {
      assertIntact(at + 2 === bytes.length && scans > 0);
      return pictureFacts(...size);
    }
    if (isFrame(code)) {
      size = [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
    }
    const next = at + 2 + bytes.readUInt16BE(at + 2);
    if (code === JPEG.SCAN) {
      scans += 1;
      at = endOfScan(bytes, next);
      assertIntact(at > next);
    } else {
      at = next;
    }
  }
  throw failed(VerifyCheck.CORRUPT);
};

function skipBlocks(bytes: Buffer, from: number): number {
  let at = from;
  for (let size = bytes.readUInt8(at); size !== 0; size = bytes.readUInt8(at)) {
    at += size + 1;
  }
  return at + 1;
}

/** The bytes of a colour table, from the flags of its descriptor. */
const colourTable = (flags: number): number => (flags >= 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);

/** Every block walked to the trailer, with at least one frame that holds coded pixels. */
export const verifyGif: StructureVerifier = async (bytes) => {
  assertType(['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6)));
  let at = 13 + colourTable(bytes.readUInt8(10));
  let frames = 0;
  while (bytes.readUInt8(at) !== 0x3b) {
    const kind = bytes.readUInt8(at);
    if (kind === 0x21) {
      at = skipBlocks(bytes, at + 2);
    } else {
      assertIntact(kind === 0x2c && bytes.readUInt16LE(at + 5) * bytes.readUInt16LE(at + 7) > 0);
      const data = at + 11 + colourTable(bytes.readUInt8(at + 9));
      assertIntact(bytes.readUInt8(data) > 0);
      at = skipBlocks(bytes, data);
      frames += 1;
    }
  }
  assertIntact(at + 1 === bytes.length);
  assertHolds(frames > 0);
  return pictureFacts(bytes.readUInt16LE(6), bytes.readUInt16LE(8));
};

type RiffChunk = { type: string; from: number; size: number };

/** The chunks of a RIFF list between two offsets; each one lies inside it. */
export function riffChunks(bytes: Buffer, from: number, end: number): RiffChunk[] {
  const chunks: RiffChunk[] = [];
  for (let at = from; at < end;) {
    const size = bytes.readUInt32LE(at + 4);
    assertIntact(at + 8 + size <= end);
    chunks.push({ type: bytes.toString('latin1', at, at + 4), from: at + 8, size });
    at += 8 + size + (size % 2);
  }
  return chunks;
}

/** Width and height of one coded WebP picture. */
function webpSize(bytes: Buffer, { type, from }: RiffChunk): readonly [number, number] {
  if (type === 'VP8L') {
    assertIntact(bytes.readUInt8(from) === 0x2f);
    const packed = bytes.readUInt32LE(from + 1);
    return [(packed & 0x3f_ff) + 1, ((packed >>> 14) & 0x3f_ff) + 1];
  }
  assertIntact(bytes.readUIntBE(from + 3, 3) === 0x9d_01_2a);
  return [bytes.readUInt16LE(from + 6) & 0x3f_ff, bytes.readUInt16LE(from + 8) & 0x3f_ff];
}

/** The RIFF size is the file's, and every frame starts with a real VP8 or VP8L picture. */
export const verifyWebp: StructureVerifier = async (bytes) => {
  assertType(
    bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP',
  );
  assertIntact(bytes.readUInt32LE(4) + 8 === bytes.length);
  const top = riffChunks(bytes, 12, bytes.length);
  // An animation keeps each picture inside a frame chunk, after its 16-byte place and timing.
  const inFrames = top
    .filter(({ type }) => type === 'ANMF')
    .flatMap(({ from, size }) => riffChunks(bytes, from + 16, from + size));
  const pictures = [...top, ...inFrames].filter(({ type }) => type === 'VP8 ' || type === 'VP8L');
  const sizes = pictures.map((chunk) => webpSize(bytes, chunk));
  const [first] = sizes;
  assertIntact(first !== undefined && sizes.every(([width, height]) => width * height > 0));
  const canvas = top.find(({ type }) => type === 'VP8X');
  return canvas === undefined
    ? pictureFacts(...first)
    : pictureFacts(
        bytes.readUIntLE(canvas.from + 4, 3) + 1,
        bytes.readUIntLE(canvas.from + 7, 3) + 1,
      );
};

/** Every size in the icon directory points at a PNG or bitmap that lies inside the file. */
export const verifyIco: StructureVerifier = async (bytes) => {
  assertType(bytes.readUInt32BE(0) === 0x00_00_01_00);
  const count = bytes.readUInt16LE(4);
  assertHolds(count > 0);
  let largest = 0;
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const size = bytes.readUInt32LE(entry + 8);
    const from = bytes.readUInt32LE(entry + 12);
    const isPng = bytes.readUInt32BE(from) === 0x89_50_4e_47;
    assertIntact(size > 0 && from + size <= bytes.length);
    assertIntact(isPng || bytes.readUInt32LE(from) === 40);
    // 0 stands for 256.
    largest = Math.max(largest, bytes.readUInt8(entry) || 256);
  }
  return pictureFacts(largest, largest);
};

/** The whole pixel array the header describes is there. */
export const verifyBmp: StructureVerifier = async (bytes) => {
  assertType(bytes.toString('latin1', 0, 2) === 'BM');
  assertIntact(bytes.readUInt32LE(2) === bytes.length);
  const width = bytes.readInt32LE(18);
  const height = Math.abs(bytes.readInt32LE(22));
  // 0 and 3 are the two uncompressed kinds.
  assertIntact([0, 3].includes(bytes.readUInt32LE(30)));
  const row = Math.ceil((width * bytes.readUInt16LE(28)) / 32) * 4;
  assertIntact(bytes.readUInt32LE(10) + row * height <= bytes.length);
  return pictureFacts(width, height);
};
