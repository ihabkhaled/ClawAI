import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createInflate } from 'node:zlib';

import { assertIntact, assertType, pictureFacts } from '../utilities/facts.utility';
import { yieldTurn } from '../utilities/turn.utility';
import type { StructureVerifier } from '../verify.types';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const CHUNK_OVERHEAD = 12; // invariant(wire): length, type and CRC around the data of a PNG chunk
const HEADER_BYTES = 13; // invariant(wire): the size of the IHDR chunk
const CHANNELS: ReadonlyMap<number, number> = new Map([
  [0, 1],
  [2, 3],
  [3, 1],
  [4, 2],
  [6, 4],
]);
/** First column, first row, column step, row step. */
type Pass = readonly [number, number, number, number];
const WHOLE: readonly Pass[] = [[0, 0, 1, 1]];
/** The seven passes of Adam7. */
const INTERLACED: readonly Pass[] = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

type Chunk = { type: string; data: Buffer };

async function chunksOf(bytes: Buffer, signal: AbortSignal): Promise<Chunk[]> {
  const chunks: Chunk[] = [];
  let at = SIGNATURE.length;
  while (at < bytes.length) {
    await yieldTurn(signal);
    const length = bytes.readUInt32BE(at);
    const end = at + CHUNK_OVERHEAD + length;
    assertIntact(end <= bytes.length);
    assertIntact(crc32(bytes.subarray(at + 4, end - 4)) === bytes.readUInt32BE(end - 4));
    chunks.push({
      type: bytes.toString('latin1', at + 4, at + 8),
      data: bytes.subarray(at + 8, end - 4),
    });
    at = end;
  }
  return chunks;
}

/** The exact number of bytes the pixels unpack to: one filter byte and the samples of every row. */
function rawBytes(header: Buffer): number {
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const channels = CHANNELS.get(header.readUInt8(9));
  assertIntact(channels !== undefined);
  const bits = header.readUInt8(8) * channels;
  const size = (columns: number, rows: number): number =>
    columns > 0 && rows > 0 ? rows * (1 + Math.ceil((columns * bits) / 8)) : 0;
  const passes = header.readUInt8(12) === 0 ? WHOLE : INTERLACED;
  return passes.reduce(
    (sum, [left, top, stepX, stepY]) =>
      sum + size(Math.ceil((width - left) / stepX), Math.ceil((height - top) / stepY)),
    0,
  );
}

/** Every chunk checked against its CRC, and the pixels unpacked to exactly the size they claim. */
export const verifyPng: StructureVerifier = async (bytes, { signal }) => {
  assertType(bytes.subarray(0, SIGNATURE.length).equals(SIGNATURE));
  const chunks = await chunksOf(bytes, signal);
  const header = chunks[0]?.data;
  assertIntact(chunks[0]?.type === 'IHDR' && header?.length === HEADER_BYTES);
  assertIntact(chunks.at(-1)?.type === 'IEND');
  const wanted = rawBytes(header);
  let got = 0;
  const count = new Writable({
    write(piece: Buffer, _encoding, done) {
      got += piece.length;
      done(got > wanted ? new Error('too many pixels') : null);
    },
  });
  const pixels = chunks.filter(({ type }) => type === 'IDAT').map(({ data }) => data);
  await pipeline(pixels, createInflate(), count, { signal });
  assertIntact(got === wanted);
  return pictureFacts(header.readUInt32BE(0), header.readUInt32BE(4));
};
