// Reads a Matroska/WebM file's Segment Info and Tracks by slicing it. Untrusted bytes: bounded, always
// moving forward, and anything odd means "unknown". Stops at the first Cluster (the media itself).

import {
  HIGHLIGHT_MKV_DEFAULT_TIMECODE_SCALE,
  HIGHLIGHT_MKV_HEADER_BYTES,
  HIGHLIGHT_MKV_ID,
  HIGHLIGHT_MKV_VIDEO_TRACK_TYPE,
  HIGHLIGHT_PREFLIGHT_MAX_ELEMENTS,
} from '@/constants/highlight-upload.constants';
import type {
  HighlightContainerElement,
  HighlightContainerWalk,
  HighlightMediaFacts,
  HighlightMkvElement,
} from '@/types/highlight-upload.types';
import { readBlobBytes } from '@/utilities/blob-read.utility';

/** The length of a variable-size integer from its first byte (1..8); 0 when invalid. */
function vintLength(first: number): number {
  for (let length = 1; length <= 8; length += 1) {
    if ((first & (0x80 >> (length - 1))) !== 0) {
      return length;
    }
  }
  return 0;
}

async function readElement(
  walk: HighlightContainerWalk,
  offset: number,
  limit: number,
): Promise<HighlightMkvElement | null> {
  walk.budget -= 1;
  if (walk.budget < 0 || offset >= limit) {
    return null;
  }
  const head = await readBlobBytes(walk.blob.slice(offset, offset + HIGHLIGHT_MKV_HEADER_BYTES));
  const idLength = vintLength(head[0] ?? 0);
  const sizeLength = vintLength(head[idLength] ?? 0);
  if (idLength === 0 || idLength > 4 || sizeLength === 0 || head.length < idLength + sizeLength) {
    return null;
  }
  const id = head.subarray(0, idLength).reduce((total, byte) => total * 256 + byte, 0);
  const mask = 0xff >> sizeLength;
  let size = (head[idLength] ?? 0) & mask;
  let isUnknown = size === mask;
  for (const byte of head.subarray(idLength + 1, idLength + sizeLength)) {
    size = size * 256 + byte;
    isUnknown = isUnknown && byte === 0xff;
  }
  const start = offset + idLength + sizeLength;
  // "Unknown size" (a live recording's segment) runs to the end of its parent.
  const end = isUnknown ? limit : Math.min(start + size, limit);
  return { id, start, end };
}

async function readUnsigned(
  walk: HighlightContainerWalk,
  element: HighlightContainerElement,
): Promise<number | null> {
  const length = element.end - element.start;
  if (length < 1 || length > 8) {
    return null;
  }
  const bytes = await readBlobBytes(walk.blob.slice(element.start, element.end));
  return bytes.reduce((total, byte) => total * 256 + byte, 0);
}

async function readFloat(
  walk: HighlightContainerWalk,
  element: HighlightContainerElement,
): Promise<number | null> {
  const length = element.end - element.start;
  if (length !== 4 && length !== 8) {
    return null;
  }
  const bytes = await readBlobBytes(walk.blob.slice(element.start, element.end));
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length === 4) {
    return data.getFloat32(0);
  }
  return bytes.length === 8 ? data.getFloat64(0) : null;
}

/** The direct children of a master element, until `visit` returns false or the budget ends. */
async function eachChild(
  walk: HighlightContainerWalk,
  range: HighlightContainerElement,
  visit: (child: HighlightMkvElement) => Promise<boolean>,
): Promise<void> {
  let offset = range.start;
  while (offset < range.end) {
    const child = await readElement(walk, offset, range.end);
    if (child === null || !(await visit(child)) || child.end <= offset) {
      return;
    }
    offset = child.end;
  }
}

async function readInfo(
  walk: HighlightContainerWalk,
  info: HighlightContainerElement,
): Promise<void> {
  let scale = HIGHLIGHT_MKV_DEFAULT_TIMECODE_SCALE;
  const found: number[] = [];
  await eachChild(walk, info, async (child) => {
    if (child.id === HIGHLIGHT_MKV_ID.TIMECODE_SCALE) {
      scale = (await readUnsigned(walk, child)) ?? scale;
    } else if (child.id === HIGHLIGHT_MKV_ID.DURATION) {
      found.push((await readFloat(walk, child)) ?? 0);
    }
    return true;
  });
  const milliseconds = Math.round(((found[0] ?? 0) * scale) / 1_000_000);
  if (Number.isFinite(milliseconds) && milliseconds > 0) {
    walk.facts.durationMs = milliseconds;
  }
}

async function readFields(
  walk: HighlightContainerWalk,
  element: HighlightContainerElement,
  fields: Map<number, number>,
): Promise<void> {
  await eachChild(walk, element, async (child) => {
    if (child.id === HIGHLIGHT_MKV_ID.VIDEO) {
      await readFields(walk, child, fields);
      return true;
    }
    const value = await readUnsigned(walk, child);
    if (value !== null) {
      fields.set(child.id, value);
    }
    return true;
  });
}

async function readTrack(
  walk: HighlightContainerWalk,
  entry: HighlightContainerElement,
): Promise<void> {
  const fields = new Map<number, number>();
  await readFields(walk, entry, fields);
  const type = fields.get(HIGHLIGHT_MKV_ID.TRACK_TYPE);
  if (type === undefined || walk.facts.hasVideo === true) {
    return;
  }
  walk.facts.hasVideo = type === HIGHLIGHT_MKV_VIDEO_TRACK_TYPE;
  if (walk.facts.hasVideo) {
    walk.facts.width = fields.get(HIGHLIGHT_MKV_ID.PIXEL_WIDTH) ?? null;
    walk.facts.height = fields.get(HIGHLIGHT_MKV_ID.PIXEL_HEIGHT) ?? null;
  }
}

async function readSegment(
  walk: HighlightContainerWalk,
  segment: HighlightContainerElement,
): Promise<void> {
  await eachChild(walk, segment, async (child) => {
    if (child.id === HIGHLIGHT_MKV_ID.INFO) {
      await readInfo(walk, child);
    } else if (child.id === HIGHLIGHT_MKV_ID.TRACKS) {
      await eachChild(walk, child, async (entry) => {
        if (entry.id === HIGHLIGHT_MKV_ID.TRACK_ENTRY) {
          await readTrack(walk, entry);
        }
        return true;
      });
    }
    return child.id !== HIGHLIGHT_MKV_ID.CLUSTER;
  });
}

export async function probeHighlightMkv(blob: Blob): Promise<HighlightMediaFacts> {
  const walk: HighlightContainerWalk = {
    blob,
    budget: HIGHLIGHT_PREFLIGHT_MAX_ELEMENTS,
    facts: { durationMs: null, width: null, height: null, hasVideo: null },
  };
  await eachChild(walk, { start: 0, end: blob.size }, async (top) => {
    if (top.id !== HIGHLIGHT_MKV_ID.SEGMENT) {
      return true;
    }
    await readSegment(walk, top);
    return false;
  });
  return walk.facts;
}
