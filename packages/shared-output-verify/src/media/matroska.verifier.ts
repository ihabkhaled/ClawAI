import { FileFormat } from '@claw/shared-types';

import { assertHolds, assertIntact, assertType, mediaFacts } from '../utilities/facts.utility';
import type { StructureVerifier } from '../verify.types';

// invariant(wire): the element ids of RFC 9559 (Matroska) this check reads
const ID = {
  HEADER: 0x1a_45_df_a3,
  DOC_TYPE: 0x42_82,
  SEGMENT: 0x18_53_80_67,
  INFO: 0x15_49_a9_66,
  TIME_SCALE: 0x2a_d7_b1,
  DURATION: 0x44_89,
  TRACKS: 0x16_54_ae_6b,
  TRACK: 0xae,
  TRACK_TYPE: 0x83,
  VIDEO: 0xe0,
  WIDTH: 0xb0,
  HEIGHT: 0xba,
  CLUSTER: 0x1f_43_b6_75,
  SIMPLE_BLOCK: 0xa3,
  BLOCK_GROUP: 0xa0,
} as const;
const VIDEO_TRACK = 1; // invariant(wire): the track type of video
const DEFAULT_SCALE = 1_000_000; // invariant(wire): nanoseconds per tick when the file names none

type Element = { id: number; from: number; end: number };

/** How many bytes a variable-length number takes: its leading zero bits, plus one. */
const widthOf = (first: number): number => Math.clz32(first) - 23;

/** The elements between two offsets; each one lies inside, or the file was cut off. */
function elementsIn(bytes: Buffer, { from, end }: Pick<Element, 'end' | 'from'>): Element[] {
  const elements: Element[] = [];
  for (let at = from; at < end;) {
    const idWidth = widthOf(bytes.readUInt8(at));
    assertIntact(idWidth <= 4);
    const sizeAt = at + idWidth;
    const width = widthOf(bytes.readUInt8(sizeAt));
    assertIntact(width <= 8);
    let size = bytes.readUInt8(sizeAt) & (0xff >>> width);
    for (let index = 1; index < width; index += 1) {
      size = size * 256 + bytes.readUInt8(sizeAt + index);
    }
    const start = sizeAt + width;
    // All ones means "until the end", which only a live recording writes: then the end is unknown.
    assertIntact(size !== 2 ** (7 * width) - 1 && start + size <= end);
    elements.push({ id: bytes.readUIntBE(at, idWidth), from: start, end: start + size });
    at = start + size;
  }
  return elements;
}

const numberAt = (bytes: Buffer, element: Element | undefined, missing: number): number =>
  element === undefined ? missing : bytes.readUIntBE(element.from, element.end - element.from);

function secondsOf(bytes: Buffer, info: Element): number {
  const parts = elementsIn(bytes, info);
  const duration = parts.find(({ id }) => id === ID.DURATION);
  const scale = parts.find(({ id }) => id === ID.TIME_SCALE);
  assertIntact(duration !== undefined);
  const ticks =
    duration.end - duration.from === 4
      ? bytes.readFloatBE(duration.from)
      : bytes.readDoubleBE(duration.from);
  return (ticks * numberAt(bytes, scale, DEFAULT_SCALE)) / 1e9;
}

function videoSize(bytes: Buffer, tracks: Element): { width: number; height: number } | undefined {
  for (const track of elementsIn(bytes, tracks).filter(({ id }) => id === ID.TRACK)) {
    const parts = elementsIn(bytes, track);
    const video = parts.find(({ id }) => id === ID.VIDEO);
    const type = parts.find(({ id }) => id === ID.TRACK_TYPE);
    if (video !== undefined && numberAt(bytes, type, 0) === VIDEO_TRACK) {
      const sizes = elementsIn(bytes, video);
      const read = (wanted: number): number =>
        numberAt(
          bytes,
          sizes.find(({ id }) => id === wanted),
          0,
        );
      return { width: read(ID.WIDTH), height: read(ID.HEIGHT) };
    }
  }
  return undefined;
}

/** WebM and MKV: every element lies inside the file, with a video track and coded blocks. */
export const verifyMatroska: StructureVerifier = async (bytes, { expected: { format } }) => {
  assertType(bytes.readUInt32BE(0) === ID.HEADER);
  const top = elementsIn(bytes, { from: 0, end: bytes.length });
  const header = top.find(({ id }) => id === ID.HEADER);
  const type = header && elementsIn(bytes, header).find(({ id }) => id === ID.DOC_TYPE);
  const name = type && bytes.toString('latin1', type.from, type.end).replaceAll('\0', '');
  assertType(name === (format === FileFormat.WEBM ? 'webm' : 'matroska'));
  const segment = top.find(({ id }) => id === ID.SEGMENT);
  assertIntact(segment !== undefined);
  const parts = elementsIn(bytes, segment);
  const info = parts.find(({ id }) => id === ID.INFO);
  const tracks = parts.find(({ id }) => id === ID.TRACKS);
  assertIntact(info !== undefined && tracks !== undefined);
  const blocks = parts
    .filter(({ id }) => id === ID.CLUSTER)
    .flatMap((cluster) => elementsIn(bytes, cluster))
    .filter(({ id }) => id === ID.SIMPLE_BLOCK || id === ID.BLOCK_GROUP);
  const size = videoSize(bytes, tracks);
  assertHolds(blocks.length > 0 && size !== undefined);
  assertIntact(size.width > 0 && size.height > 0);
  return mediaFacts(secondsOf(bytes, info), size);
};
