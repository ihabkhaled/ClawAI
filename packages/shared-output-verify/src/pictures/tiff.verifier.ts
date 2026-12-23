import { assertHolds, assertIntact, assertType, pictureFacts } from '../utilities/facts.utility';
import type { StructureVerifier } from '../verify.types';

// invariant(wire): the tags of TIFF 6.0 that say where the picture is
const TAG = {
  WIDTH: 256,
  HEIGHT: 257,
  STRIP_OFFSETS: 273,
  STRIP_SIZES: 279,
  TILE_OFFSETS: 324,
  TILE_SIZES: 325,
} as const;
/** Bytes of the two number types those tags use: short and long. */
const TYPE_BYTES: ReadonlyMap<number, number> = new Map([
  [3, 2],
  [4, 4],
]);
/** Bytes of every number type of the format, by its code. */
const VALUE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
const ENTRY = 12; // invariant(wire): the size of one directory entry

type Reader = { short: (at: number) => number; long: (at: number) => number };

function readerOf(bytes: Buffer): Reader {
  const mark = bytes.toString('latin1', 0, 4);
  assertType(mark === 'II*\0' || mark === 'MM\0*');
  return mark.startsWith('II')
    ? { short: (at) => bytes.readUInt16LE(at), long: (at) => bytes.readUInt32LE(at) }
    : { short: (at) => bytes.readUInt16BE(at), long: (at) => bytes.readUInt32BE(at) };
}

function valuesAt({ short, long }: Reader, entry: number, maxCount: number): number[] {
  const size = TYPE_BYTES.get(short(entry + 2));
  const count = long(entry + 4);
  assertIntact(size !== undefined && count <= maxCount);
  const from = size * count <= 4 ? entry + 8 : long(entry + 8);
  return Array.from({ length: count }, (_, index) =>
    size === 2 ? short(from + index * 2) : long(from + index * 4),
  );
}

/** Every page of the file: it has a size, and all its strips or tiles lie inside the file. */
export const verifyTiff: StructureVerifier = async (bytes, { limits }) => {
  const reader = readerOf(bytes);
  const sizes: (readonly [number, number])[] = [];
  for (let at = reader.long(4); at !== 0;) {
    // A directory chain that never ends is not a picture.
    assertIntact(sizes.length < limits.maxPages);
    const count = reader.short(at);
    const tags = new Map<number, number[]>();
    for (let index = 0; index < count; index += 1) {
      const entry = at + 2 + index * ENTRY;
      const tag = reader.short(entry);
      const size = reader.long(entry + 4) * (VALUE_BYTES.at(reader.short(entry + 2)) ?? 0);
      assertIntact(size <= 4 || reader.long(entry + 8) + size <= bytes.length);
      if (Object.values(TAG).some((wanted) => wanted === tag)) {
        tags.set(tag, valuesAt(reader, entry, bytes.length));
      }
    }
    const offsets = tags.get(TAG.STRIP_OFFSETS) ?? tags.get(TAG.TILE_OFFSETS) ?? [];
    const lengths = tags.get(TAG.STRIP_SIZES) ?? tags.get(TAG.TILE_SIZES) ?? [];
    assertIntact(offsets.length > 0 && offsets.length === lengths.length);
    const isInside = offsets.every((from, index) => {
      const length = lengths.at(index) ?? 0;
      return length > 0 && from + length <= bytes.length;
    });
    assertIntact(isInside);
    sizes.push([tags.get(TAG.WIDTH)?.[0] ?? 0, tags.get(TAG.HEIGHT)?.[0] ?? 0]);
    at = reader.long(at + 2 + count * ENTRY);
  }
  const [first] = sizes;
  assertHolds(first !== undefined);
  return { ...pictureFacts(...first), pages: sizes.length };
};
