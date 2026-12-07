// The server's refusals of a file (`highlightUploadSniff`, `highlightSourceFileError`), asked before a
// byte is sent. Only a value that WAS read can refuse; the server stays the authority.

import {
  HIGHLIGHT_UPLOAD_EBML_MAGIC,
  HIGHLIGHT_UPLOAD_FIRST_ATOMS,
  HIGHLIGHT_UPLOAD_SNIFF_BYTES,
  HIGHLIGHT_UPLOAD_TOLERANCE_MIN_MS,
  HIGHLIGHT_UPLOAD_TOLERANCE_PER_MILLE,
} from '@/constants/highlight-upload.constants';
import { HighlightUploadProblemKind } from '@/enums/highlight.enum';
import type {
  HighlightMediaFacts,
  HighlightPreflightLimits,
  HighlightPreflightResult,
  HighlightUploadProblem,
} from '@/types/highlight-upload.types';
import { readBlobBytes } from '@/utilities/blob-read.utility';
import { probeHighlightMkv } from '@/utilities/highlight-mkv-probe.utility';
import { probeHighlightMp4 } from '@/utilities/highlight-mp4-probe.utility';
import { probeHighlightWithVideoElement } from '@/utilities/highlight-video-element-probe.utility';

export function highlightSniffContainer(head: Uint8Array): 'ISO_BMFF' | 'EBML' | null {
  if (
    head.length >= 8 &&
    HIGHLIGHT_UPLOAD_FIRST_ATOMS.includes(String.fromCharCode(...head.subarray(4, 8)))
  ) {
    return 'ISO_BMFF';
  }
  return HIGHLIGHT_UPLOAD_EBML_MAGIC.every((byte, index) => head[index] === byte) ? 'EBML' : null;
}

/** 5 s or 0.5% of the file's own length, whichever is more. */
export function highlightDurationToleranceMs(durationMs: number): number {
  return Math.max(
    HIGHLIGHT_UPLOAD_TOLERANCE_MIN_MS,
    Math.ceil((durationMs * HIGHLIGHT_UPLOAD_TOLERANCE_PER_MILLE) / 1000),
  );
}

export function highlightFactsProblem(
  facts: HighlightMediaFacts,
  limits: HighlightPreflightLimits,
): HighlightUploadProblem | null {
  if (facts.hasVideo === false) {
    return { kind: HighlightUploadProblemKind.UNSUPPORTED };
  }
  const { durationMs, width, height } = facts;
  if (
    durationMs !== null &&
    limits.maxSeconds !== null &&
    durationMs > limits.maxSeconds * 1000 + highlightDurationToleranceMs(durationMs)
  ) {
    return {
      kind: HighlightUploadProblemKind.TOO_LONG,
      value: durationMs / 1000,
      limit: limits.maxSeconds,
    };
  }
  if (width === null || height === null) {
    return null;
  }
  // The smaller side, so a portrait video is judged like a landscape one.
  if (limits.maxHeight !== null && Math.min(width, height) > limits.maxHeight) {
    return { kind: HighlightUploadProblemKind.TOO_TALL, width, height, limit: limits.maxHeight };
  }
  if (limits.maxPixels !== null && width * height > limits.maxPixels) {
    return {
      kind: HighlightUploadProblemKind.TOO_MANY_PIXELS,
      width,
      height,
      limit: limits.maxPixels,
    };
  }
  return null;
}

/** Container headers first; the browser's player only for what they did not say. */
export async function readHighlightMediaFacts(
  file: Blob,
  container: 'ISO_BMFF' | 'EBML',
): Promise<HighlightMediaFacts> {
  const parse = container === 'ISO_BMFF' ? probeHighlightMp4 : probeHighlightMkv;
  const parsed = await parse(file).catch(() => ({
    durationMs: null,
    width: null,
    height: null,
    hasVideo: null,
  }));
  const isComplete = parsed.durationMs !== null && parsed.width !== null && parsed.height !== null;
  if (isComplete || parsed.hasVideo === false) {
    return parsed;
  }
  const played = await probeHighlightWithVideoElement(file);
  return {
    durationMs: parsed.durationMs ?? played.durationMs,
    width: parsed.width ?? played.width,
    height: parsed.height ?? played.height,
    hasVideo: parsed.hasVideo ?? played.hasVideo,
  };
}

/** Signature, then what the headers say. The extension and size are checked before this. */
export async function runHighlightPreflight(
  file: Blob,
  limits: HighlightPreflightLimits,
): Promise<HighlightPreflightResult> {
  let head: Uint8Array;
  try {
    head = await readBlobBytes(file.slice(0, HIGHLIGHT_UPLOAD_SNIFF_BYTES));
  } catch {
    return { problem: { kind: HighlightUploadProblemKind.FILE_GONE }, lengthUnchecked: false };
  }
  const container = highlightSniffContainer(head);
  if (container === null) {
    return { problem: { kind: HighlightUploadProblemKind.UNSUPPORTED }, lengthUnchecked: false };
  }
  const facts = await readHighlightMediaFacts(file, container);
  return {
    problem: highlightFactsProblem(facts, limits),
    lengthUnchecked: facts.durationMs === null && limits.maxSeconds !== null,
  };
}
