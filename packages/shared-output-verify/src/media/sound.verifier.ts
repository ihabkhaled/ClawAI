import { riffChunks } from '../pictures/raster.verifier';
import { assertHolds, assertIntact, assertType, mediaFacts } from '../utilities/facts.utility';
import { yieldTurn } from '../utilities/turn.utility';
import type { StructureVerifier } from '../verify.types';

const FRAMES_PER_TURN = 5_000; // invariant(math): frames or pages read in one event-loop turn

/** The RIFF size is the file's, and the samples the header describes are there. */
export const verifyWav: StructureVerifier = async (bytes) => {
  assertType(
    bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WAVE',
  );
  assertIntact(bytes.readUInt32LE(4) + 8 === bytes.length);
  const chunks = riffChunks(bytes, 12, bytes.length);
  const format = chunks.find(({ type }) => type === 'fmt ');
  const data = chunks.find(({ type }) => type === 'data');
  assertIntact(format !== undefined && data !== undefined);
  const bytesPerSecond = bytes.readUInt32LE(format.from + 8);
  assertIntact(bytesPerSecond > 0 && bytes.readUInt16LE(format.from + 2) > 0);
  return mediaFacts(data.size / bytesPerSecond);
};

// invariant(wire): kilobits per second of an MPEG layer III frame, by version and header index
const MPEG1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
// invariant(wire): samples per second by header index; MPEG-2 halves them and MPEG-2.5 quarters them
const SAMPLE_RATES = [44_100, 48_000, 32_000];
/** What those rates are divided by, by version bits; 1 is not a version. */
const RATE_DIVISORS = [4, 1, 2, 1];
const ID3_HEADER = 10; // invariant(wire): the size of an ID3v2 header
const ID3V1_SIZE = 128; // invariant(wire): the size of the old tag at the end of a file

/** The bytes and the seconds of the layer III frame at `at`. */
function mp3Frame(bytes: Buffer, at: number): { size: number; seconds: number } {
  const header = bytes.readUInt32BE(at);
  const version = (header >>> 19) & 3;
  assertIntact(header >>> 21 === 0x7_ff && ((header >>> 17) & 3) === 1 && version !== 1);
  const kbps = (version === 3 ? MPEG1_KBPS : MPEG2_KBPS).at((header >>> 12) & 15) ?? 0;
  const rate = SAMPLE_RATES.at((header >>> 10) & 3);
  assertIntact(kbps > 0 && rate !== undefined && ((header >>> 12) & 15) !== 15);
  assertIntact(((header >>> 10) & 3) !== 3);
  const samplesPerSecond = rate / (RATE_DIVISORS.at(version) ?? 1);
  const samples = version === 3 ? 1152 : 576;
  const padding = (header >>> 9) & 1;
  return {
    size: Math.floor((samples * 125 * kbps) / samplesPerSecond) + padding,
    seconds: samples / samplesPerSecond,
  };
}

/** Every frame walked from the tag to the end of the file. */
export const verifyMp3: StructureVerifier = async (bytes, { signal }) => {
  let at = 0;
  if (bytes.toString('latin1', 0, 3) === 'ID3') {
    const [a = 0, b = 0, c = 0, d = 0] = bytes.subarray(6, 10);
    at = ID3_HEADER + ((a << 21) | (b << 14) | (c << 7) | d);
  } else {
    assertType(bytes.readUInt16BE(0) >= 0xff_e0);
  }
  const hasOldTag = bytes.toString('latin1', bytes.length - ID3V1_SIZE).startsWith('TAG');
  const end = bytes.length - (hasOldTag ? ID3V1_SIZE : 0);
  let seconds = 0;
  for (let frames = 0; at < end; frames += 1) {
    if (frames % FRAMES_PER_TURN === 0) {
      await yieldTurn(signal);
    }
    const frame = mp3Frame(bytes, at);
    at += frame.size;
    seconds += frame.seconds;
  }
  assertIntact(at === end);
  return mediaFacts(seconds);
};

/** The remainders of every byte value for a CRC with no reflection. */
function crcTable(polynomial: number, bits: number): Uint32Array {
  const top = 2 ** (bits - 1);
  const mask = 2 ** bits - 1;
  return Uint32Array.from({ length: 256 }, (_, value) => {
    let crc = value * 2 ** (bits - 8);
    for (let bit = 0; bit < 8; bit += 1) {
      crc = ((crc >= top ? (crc * 2) ^ polynomial : crc * 2) & mask) >>> 0;
    }
    return crc;
  });
}

const FLAC_CRC = crcTable(0x80_05, 16);
const OGG_CRC = crcTable(0x04_c1_1d_b7, 32);

/** The samples in one FLAC frame, from the code in its header. */
function flacBlock(bytes: Buffer, at: number): number {
  const code = bytes.readUInt8(at + 2) >>> 4;
  if (code === 1) {
    return 192;
  }
  if (code >= 2 && code <= 5) {
    return 576 * 2 ** (code - 2);
  }
  if (code >= 8) {
    return 256 * 2 ** (code - 8);
  }
  assertIntact(code === 6 || code === 7);
  // The size follows the frame number, which is written like one UTF-8 character.
  const lead = bytes.readUInt8(at + 4);
  const after = at + 4 + Math.max(1, Math.clz32(~(lead << 24)));
  return 1 + (code === 6 ? bytes.readUInt8(after) : bytes.readUInt16BE(after));
}

const isFlacSync = (bytes: Buffer, at: number): boolean =>
  bytes.at(at) === 0xff && (bytes.at(at + 1) ?? 0) >>> 1 === 0x7c;

/**
 * The CRC over a frame and its own checksum is zero, so a zero just before the next frame mark is the
 * end of a whole frame. The samples found that way are the ones the header promised.
 */
export const verifyFlac: StructureVerifier = async (bytes, { signal }) => {
  assertType(bytes.toString('latin1', 0, 4) === 'fLaC');
  let at = 4;
  for (let isLast = false; !isLast;) {
    isLast = bytes.readUInt8(at) >= 0x80;
    at += 4 + bytes.readUIntBE(at + 1, 3);
  }
  // Bytes 18 to 25: 20 bits of rate, 3 of channels, 5 of depth, 36 of sample count.
  const rate = bytes.readUIntBE(18, 3) >>> 4;
  const total = (bytes.readUInt8(21) & 15) * 2 ** 32 + bytes.readUInt32BE(22);
  assertIntact(at <= bytes.length);
  assertHolds(at < bytes.length);
  assertIntact(isFlacSync(bytes, at) && rate > 0);
  let samples = flacBlock(bytes, at);
  let crc = 0;
  let start = at;
  for (; at < bytes.length; at += 1) {
    if (at % 65_536 === 0) {
      await yieldTurn(signal);
    }
    if (crc === 0 && at > start && isFlacSync(bytes, at)) {
      samples += flacBlock(bytes, at);
      start = at;
    }
    crc = ((crc << 8) & 0xff_ff) ^ (FLAC_CRC.at((crc >>> 8) ^ bytes.readUInt8(at)) ?? 0);
  }
  assertIntact(crc === 0 && (total === 0 || samples === total));
  return mediaFacts(samples / rate);
};

function oggCrc(page: Buffer): number {
  let crc = 0;
  for (const [index, byte] of page.entries()) {
    // The checksum is computed with its own four bytes as zero.
    const value = index >= 22 && index < 26 ? 0 : byte;
    crc = ((crc << 8) ^ (OGG_CRC.at((crc >>> 24) ^ value) ?? 0)) >>> 0;
  }
  return crc;
}

/** Sample rate of the sound in the first page; Opus always counts at 48 kHz. */
function oggRate(packet: Buffer, isOpusOnly: boolean): number {
  if (packet.toString('latin1', 0, 8) === 'OpusHead') {
    return 48_000;
  }
  assertType(!isOpusOnly);
  if (packet.toString('latin1', 1, 7) === 'vorbis') {
    return packet.readUInt32LE(12);
  }
  // FLAC inside Ogg: the stream information starts 17 bytes in.
  assertIntact(packet.toString('latin1', 1, 5) === 'FLAC');
  return packet.readUIntBE(27, 3) >>> 4;
}

/** Every page checked against its CRC, from a first page to one marked as the last. */
function oggVerifier(isOpusOnly: boolean): StructureVerifier {
  return async (bytes, { signal }) => {
    assertType(bytes.toString('latin1', 0, 4) === 'OggS');
    let at = 0;
    let rate = 0;
    let position = 0;
    let isEnded = false;
    for (let pages = 0; at < bytes.length; pages += 1) {
      if (pages % 20 === 0) {
        await yieldTurn(signal);
      }
      assertIntact(bytes.toString('latin1', at, at + 4) === 'OggS');
      const body = at + 27 + bytes.readUInt8(at + 26);
      assertIntact(body <= bytes.length);
      const size = bytes.subarray(at + 27, body).reduce((sum, part) => sum + part, 0);
      assertIntact(body + size <= bytes.length);
      const page = bytes.subarray(at, body + size);
      assertIntact(oggCrc(page) === page.readUInt32LE(22));
      if (pages === 0) {
        rate = oggRate(bytes.subarray(body, body + size), isOpusOnly);
      }
      const granule = page.readBigInt64LE(6);
      position = Math.max(position, Number(granule));
      isEnded = (page.readUInt8(5) & 4) !== 0;
      at += page.length;
    }
    assertIntact(isEnded && rate > 0);
    return mediaFacts(position / rate);
  };
}

export const verifyOgg = oggVerifier(false);
export const verifyOpus = oggVerifier(true);
