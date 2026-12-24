import { crc32 } from 'node:zlib';

import { assertHolds, assertIntact, assertType } from '../utilities/facts.utility';
import type { StructureVerifier } from '../verify.types';

const SIGNATURE = Buffer.from('377abcaf271c', 'hex');
const HEADER_SIZE = 32; // invariant(wire): the signature header of a 7z file

/**
 * Both checksums of a 7z file hold and its table of contents ends exactly where the file does, so it
 * was not cut off or changed. The table itself is compressed (or locked): its names are not read.
 */
export const verifySevenZip: StructureVerifier = async (bytes) => {
  assertType(bytes.subarray(0, SIGNATURE.length).equals(SIGNATURE));
  assertIntact(crc32(bytes.subarray(12, HEADER_SIZE)) === bytes.readUInt32LE(8));
  const from = HEADER_SIZE + Number(bytes.readBigUInt64LE(12));
  const size = Number(bytes.readBigUInt64LE(20));
  assertHolds(size > 0);
  assertIntact(from + size === bytes.length);
  assertIntact(crc32(bytes.subarray(from)) === bytes.readUInt32LE(28));
  return { text: '', hasVisual: true };
};
