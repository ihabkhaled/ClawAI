// Reads an MP4/MOV file's own headers by slicing it (the `moov` box may be at the end). Every number
// comes from untrusted bytes: every step moves forward, is bounded, and an odd value means "unknown".

import {
  HIGHLIGHT_MP4_CONTAINERS,
  HIGHLIGHT_MP4_FIELD_BYTES,
  HIGHLIGHT_MP4_HEADER_BYTES,
  HIGHLIGHT_MP4_LARGE_HEADER_BYTES,
  HIGHLIGHT_PREFLIGHT_MAX_DEPTH,
  HIGHLIGHT_PREFLIGHT_MAX_ELEMENTS,
} from '@/constants/highlight-upload.constants';
import type {
  HighlightContainerElement,
  HighlightContainerWalk,
  HighlightMediaFacts,
  HighlightMp4Box,
  HighlightMp4Track,
} from '@/types/highlight-upload.types';
import { readBlobBytes } from '@/utilities/blob-read.utility';

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function fourCc(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/** The box that starts at `offset`; null when the header is short or claims an impossible size. */
async function readBox(
  walk: HighlightContainerWalk,
  offset: number,
  limit: number,
): Promise<HighlightMp4Box | null> {
  walk.budget -= 1;
  if (walk.budget < 0 || offset + HIGHLIGHT_MP4_HEADER_BYTES > limit) {
    return null;
  }
  const head = await readBlobBytes(
    walk.blob.slice(offset, offset + HIGHLIGHT_MP4_LARGE_HEADER_BYTES),
  );
  if (head.length < HIGHLIGHT_MP4_HEADER_BYTES) {
    return null;
  }
  const data = view(head);
  let size = data.getUint32(0);
  let header = HIGHLIGHT_MP4_HEADER_BYTES;
  if (size === 1) {
    if (head.length < HIGHLIGHT_MP4_LARGE_HEADER_BYTES) {
      return null;
    }
    size = data.getUint32(8) * 2 ** 32 + data.getUint32(12);
    header = HIGHLIGHT_MP4_LARGE_HEADER_BYTES;
  } else if (size === 0) {
    size = limit - offset;
  }
  // A size smaller than its own header would never move the walk forward.
  if (!Number.isSafeInteger(size) || size < header) {
    return null;
  }
  return { type: fourCc(head, 4), start: offset + header, end: Math.min(offset + size, limit) };
}

function payload(
  walk: HighlightContainerWalk,
  box: HighlightContainerElement,
): Promise<Uint8Array> {
  const end = Math.min(box.end, box.start + HIGHLIGHT_MP4_FIELD_BYTES);
  return readBlobBytes(walk.blob.slice(box.start, end));
}

/** `mvhd`: duration in units of its time scale; version 1 has 64-bit times. */
async function readMovieHeader(walk: HighlightContainerWalk, box: HighlightMp4Box): Promise<void> {
  const bytes = await payload(walk, box);
  const data = view(bytes);
  const isLong = bytes[0] === 1;
  if (bytes.length < (isLong ? 32 : 20)) {
    return;
  }
  const scale = data.getUint32(isLong ? 20 : 12);
  const high = isLong ? data.getUint32(24) : 0;
  const low = data.getUint32(isLong ? 28 : 16);
  // All ones means "unknown"; zero is what a fragmented file writes.
  const isUnknown = low === 0xffffffff && (!isLong || high === 0xffffffff);
  const units = high * 2 ** 32 + low;
  if (scale === 0 || units === 0 || isUnknown) {
    return;
  }
  walk.facts.durationMs = Math.round((units / scale) * 1000);
}

/** `hdlr` says whether the track is video; the first `stsd` entry carries the coded picture size. */
async function readTrackBox(
  walk: HighlightContainerWalk,
  box: HighlightMp4Box,
  track: HighlightMp4Track,
): Promise<void> {
  const bytes = await payload(walk, box);
  if (box.type === 'hdlr' && bytes.length >= 12) {
    // A QuickTime `minf` has a second, data handler: it says nothing about the media.
    if (fourCc(bytes, 4) !== 'dhlr') {
      track.isVideo = fourCc(bytes, 8) === 'vide';
    }
    return;
  }
  if (box.type === 'stsd' && bytes.length >= 44) {
    const data = view(bytes);
    track.width = data.getUint16(40);
    track.height = data.getUint16(42);
  }
}

function applyTrack(facts: HighlightMediaFacts, track: HighlightMp4Track): void {
  if (track.isVideo === null) {
    return;
  }
  if (!track.isVideo) {
    facts.hasVideo = facts.hasVideo ?? false;
    return;
  }
  // The first video track is the one the server judges.
  if (facts.hasVideo !== true) {
    facts.hasVideo = true;
    facts.width = track.width === 0 ? null : track.width;
    facts.height = track.height === 0 ? null : track.height;
  }
}

async function walkBoxes(
  walk: HighlightContainerWalk,
  range: HighlightContainerElement,
  depth: number,
  track: HighlightMp4Track | null,
): Promise<void> {
  let offset = range.start;
  while (offset < range.end) {
    const box = await readBox(walk, offset, range.end);
    if (box === null) {
      return;
    }
    const canDescend = depth < HIGHLIGHT_PREFLIGHT_MAX_DEPTH;
    if (box.type === 'mvhd') {
      await readMovieHeader(walk, box);
    } else if (box.type === 'trak' && canDescend) {
      const own: HighlightMp4Track = { isVideo: null, width: null, height: null };
      await walkBoxes(walk, box, depth + 1, own);
      applyTrack(walk.facts, own);
    } else if (HIGHLIGHT_MP4_CONTAINERS.includes(box.type) && canDescend) {
      await walkBoxes(walk, box, depth + 1, track);
    } else if (track !== null && (box.type === 'hdlr' || box.type === 'stsd')) {
      await readTrackBox(walk, box, track);
    }
    offset = box.end;
  }
}

export async function probeHighlightMp4(blob: Blob): Promise<HighlightMediaFacts> {
  const walk: HighlightContainerWalk = {
    blob,
    budget: HIGHLIGHT_PREFLIGHT_MAX_ELEMENTS,
    facts: { durationMs: null, width: null, height: null, hasVideo: null },
  };
  await walkBoxes(walk, { start: 0, end: blob.size }, 0, null);
  return walk.facts;
}
