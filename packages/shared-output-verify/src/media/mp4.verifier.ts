import { FileFormat } from '@claw/shared-types';

import { assertHolds, assertIntact, assertType, mediaFacts } from '../utilities/facts.utility';
import type { StructureVerifier } from '../verify.types';

type Box = { type: string; from: number; end: number };

const HEADER = 8; // invariant(wire): size and type of an ISO media box
const LONG_HEADER = 16; // invariant(wire): the same with a 64-bit size
const BOXES_TO_MEDIA = ['mdia'] as const;

/** The boxes between two offsets; together they fill the space exactly. */
function boxesIn(bytes: Buffer, { from, end }: Pick<Box, 'end' | 'from'>): Box[] {
  const boxes: Box[] = [];
  for (let at = from; at < end;) {
    const short = bytes.readUInt32BE(at);
    const isLong = short === 1;
    const size = isLong ? Number(bytes.readBigUInt64BE(at + HEADER)) : short;
    const start = at + (isLong ? LONG_HEADER : HEADER);
    const boxEnd = size === 0 ? end : at + size;
    assertIntact(boxEnd >= start && boxEnd <= end);
    boxes.push({ type: bytes.toString('latin1', at + 4, at + 8), from: start, end: boxEnd });
    at = boxEnd;
  }
  return boxes;
}

function find(bytes: Buffer, parent: Box, ...path: readonly string[]): Box | undefined {
  return path.reduce<Box | undefined>(
    (box, type) => box && boxesIn(bytes, box).find((child) => child.type === type),
    parent,
  );
}

/** Duration in seconds of a movie header; version 1 has 64-bit numbers. */
function secondsOf(bytes: Buffer, { from }: Box): number {
  return bytes.readUInt8(from) === 1
    ? Number(bytes.readBigUInt64BE(from + 24)) / bytes.readUInt32BE(from + 20)
    : bytes.readUInt32BE(from + 16) / bytes.readUInt32BE(from + 12);
}

/** The samples of a track, every chunk of which starts inside a media data box. */
function samplesOf(bytes: Buffer, table: Box, media: readonly Box[]): number {
  const boxes = boxesIn(bytes, table);
  const sizes = boxes.find(({ type }) => type === 'stsz');
  const chunks = boxes.find(({ type }) => type === 'stco' || type === 'co64');
  assertIntact(sizes !== undefined && chunks !== undefined);
  const isLong = chunks.type === 'co64';
  const count = bytes.readUInt32BE(chunks.from + 4);
  assertIntact(count * (isLong ? 8 : 4) <= chunks.end - chunks.from);
  for (let index = 0; index < count; index += 1) {
    const place = chunks.from + 8 + index * (isLong ? 8 : 4);
    const offset = isLong ? Number(bytes.readBigUInt64BE(place)) : bytes.readUInt32BE(place);
    assertIntact(media.some(({ from, end }) => offset >= from && offset < end));
  }
  return bytes.readUInt32BE(sizes.from + 8);
}

type Track = { kind: string; samples: number; width: number; height: number };

function trackOf(bytes: Buffer, track: Box, media: readonly Box[]): Track {
  const handler = find(bytes, track, ...BOXES_TO_MEDIA, 'hdlr');
  const table = find(bytes, track, ...BOXES_TO_MEDIA, 'minf', 'stbl');
  const header = find(bytes, track, 'tkhd');
  assertIntact(handler !== undefined && table !== undefined && header !== undefined);
  return {
    kind: bytes.toString('latin1', handler.from + 8, handler.from + 12),
    samples: samplesOf(bytes, table, media),
    // The last two numbers of the track header, 16.16 fixed point.
    width: bytes.readUInt16BE(header.end - 8),
    height: bytes.readUInt16BE(header.end - 4),
  };
}

/** MP4, MOV and M4A: the box tree fills the file, and every track points at media that is there. */
export const verifyMp4: StructureVerifier = async (bytes, { expected: { format } }) => {
  assertType(bytes.toString('latin1', 4, 8) === 'ftyp');
  const isQuickTime = bytes.toString('latin1', 8, 12) === 'qt  ';
  assertType(isQuickTime === (format === FileFormat.MOV));
  const top = boxesIn(bytes, { from: 0, end: bytes.length });
  const movie = top.find(({ type }) => type === 'moov');
  const media = top.filter(({ type }) => type === 'mdat');
  const header = movie && find(bytes, movie, 'mvhd');
  assertIntact(movie !== undefined && header !== undefined && media.length > 0);
  const tracks = boxesIn(bytes, movie)
    .filter(({ type }) => type === 'trak')
    .map((track) => trackOf(bytes, track, media));
  const wanted = format === FileFormat.M4A ? 'soun' : 'vide';
  const main = tracks.find(({ kind, samples }) => kind === wanted && samples > 0);
  assertHolds(main !== undefined);
  const seconds = secondsOf(bytes, header);
  if (wanted === 'soun') {
    return mediaFacts(seconds);
  }
  assertIntact(main.width > 0 && main.height > 0);
  return mediaFacts(seconds, { width: main.width, height: main.height });
};
