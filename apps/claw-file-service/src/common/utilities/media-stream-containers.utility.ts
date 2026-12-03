import {
  AC3_HEADER_BYTES,
  AC3_MAX_BSID,
  AC3_MAX_FRAME_SIZE_CODE,
  AC3_RESERVED_CODE,
  AC3_SYNC_WORD,
  ADTS_SAMPLE_RATE_COUNT,
  ADTS_SYNC_MASK,
  ADTS_SYNC_VALUE,
  ATOM_EXTENDED_HEADER_BYTES,
  ATOM_EXTENDED_SIZE_MARK,
  ATOM_HEADER_BYTES,
  EAC3_MAX_BSID,
  FLV_HEADER_BYTES,
  FLV_RESERVED_FLAGS_MASK,
  FLV_SIGNATURE,
  ISO_BMFF_FIRST_ATOMS,
  MPEG_BAD_BITRATE_INDEX,
  MPEG_BAD_SAMPLE_RATE_INDEX,
  MPEG_RESERVED_VERSION,
  MPEG_STREAM_LAYERS,
  TS_ADAPTATION_CONTROL_MASK,
  TS_PACKET_LAYOUTS,
  TS_REQUIRED_PACKETS,
  TS_SYNC_BYTE,
} from '../../modules/files/constants/file-security.constants';

/**
 * The recording containers only the stream scan takes (ADR-262 addendum). They say nothing about safety: ClamAV
 * judges the bytes. They only keep a page, a program or a text file from being scanned as a "recording".
 */
export function isStreamOnlyContainer(head: Buffer, totalBytes: number): boolean {
  return (
    isTransportStream(head) || isFlv(head) || isAc3(head) || isAtomWithoutFtyp(head, totalBytes)
  );
}

/**
 * A sane MPEG audio (layer II or III) or ADTS frame header, beyond the sync pairs the upload check lists: a frame
 * with a CRC, MPEG-2.5, layer II. For the audio class of the stream scan only.
 */
export function isMpegAudioFrame(head: Buffer): boolean {
  if (head.length < 3 || head.readUInt8(0) !== 0xff) {
    return false;
  }
  const second = head.readUInt8(1);
  const third = head.readUInt8(2);
  return (second & ADTS_SYNC_MASK) === ADTS_SYNC_VALUE
    ? ((third >> 2) & 0x0f) < ADTS_SAMPLE_RATE_COUNT
    : (second & 0xe0) === 0xe0 &&
        ((second >> 3) & 0x03) !== MPEG_RESERVED_VERSION &&
        MPEG_STREAM_LAYERS.has((second >> 1) & 0x03) &&
        third >> 4 !== MPEG_BAD_BITRATE_INDEX &&
        ((third >> 2) & 0x03) !== MPEG_BAD_SAMPLE_RATE_INDEX;
}

function isTransportStream(head: Buffer): boolean {
  return TS_PACKET_LAYOUTS.some(({ packetBytes, firstSync }) =>
    Array.from(
      { length: TS_REQUIRED_PACKETS },
      (_, index) => firstSync + index * packetBytes,
    ).every(
      (offset) =>
        head.length >= offset + 4 &&
        head.readUInt8(offset) === TS_SYNC_BYTE &&
        (head.readUInt8(offset + 3) & TS_ADAPTATION_CONTROL_MASK) !== 0,
    ),
  );
}

// 'FLV', version 1, a flags byte with no reserved bit, and a header size of exactly 9.
function isFlv(head: Buffer): boolean {
  return (
    head.length >= FLV_HEADER_BYTES &&
    head.subarray(0, FLV_SIGNATURE.length).equals(FLV_SIGNATURE) &&
    (head.readUInt8(4) & FLV_RESERVED_FLAGS_MASK) === 0 &&
    head.readUInt32BE(5) === FLV_HEADER_BYTES
  );
}

// 0B 77, then a bitstream id that says which header this is: AC-3 (no reserved sample rate, a frame size code in
// range) or E-AC-3 (no reserved stream type, and not both sample rate codes reserved).
function isAc3(head: Buffer): boolean {
  if (head.length < AC3_HEADER_BYTES || head.readUInt16BE(0) !== AC3_SYNC_WORD) {
    return false;
  }
  const bsid = head.readUInt8(5) >> 3;
  const rate = head.readUInt8(4) >> 6;
  if (bsid <= AC3_MAX_BSID) {
    return rate !== AC3_RESERVED_CODE && (head.readUInt8(4) & 0x3f) <= AC3_MAX_FRAME_SIZE_CODE;
  }
  const secondRate = (head.readUInt8(4) >> 4) & 0x03;
  return (
    bsid <= EAC3_MAX_BSID &&
    head.readUInt8(2) >> 6 !== AC3_RESERVED_CODE &&
    (rate !== AC3_RESERVED_CODE || secondRate !== AC3_RESERVED_CODE)
  );
}

// A first atom of a known type whose size holds at least its own header and no more than the whole body. A size
// of 0 ("to the end") is refused: as the first atom it leaves nothing for the rest of the file.
function isAtomWithoutFtyp(head: Buffer, totalBytes: number): boolean {
  if (
    head.length < ATOM_HEADER_BYTES ||
    !ISO_BMFF_FIRST_ATOMS.has(head.toString('latin1', 4, ATOM_HEADER_BYTES))
  ) {
    return false;
  }
  const size = head.readUInt32BE(0);
  if (size !== ATOM_EXTENDED_SIZE_MARK) {
    return size >= ATOM_HEADER_BYTES && size <= totalBytes;
  }
  if (head.length < ATOM_EXTENDED_HEADER_BYTES) {
    return false;
  }
  const extended = head.readBigUInt64BE(ATOM_HEADER_BYTES);
  return extended >= BigInt(ATOM_EXTENDED_HEADER_BYTES) && extended <= BigInt(totalBytes);
}
