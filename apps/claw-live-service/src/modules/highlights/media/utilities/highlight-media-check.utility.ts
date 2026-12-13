// Bounds on what the tools are asked for and on what a downloaded or decoded file turned out to be.

import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type {
  HighlightFrameRequest,
  HighlightMediaFileInfo,
  HighlightSheetFile,
  HighlightSheetLayout,
} from '../../contracts/types/highlight-media.types';
import {
  HIGHLIGHT_DECODE_MIN_TIMEOUT_MS,
  HIGHLIGHT_DECODE_TIMEOUT_FACTOR,
  HIGHLIGHT_FRAME_MAX_WIDTH,
  HIGHLIGHT_FRAME_MIN_WIDTH,
  HIGHLIGHT_MAX_FRAMES_PER_CALL,
  HIGHLIGHT_MAX_FRAMES_PER_SECOND,
  HIGHLIGHT_MAX_PIXELS,
  HIGHLIGHT_SHEET_INDEX_DIGITS,
  HIGHLIGHT_SHEET_MAX_CELL,
  HIGHLIGHT_SHEET_MAX_COUNT,
  HIGHLIGHT_SHEET_MAX_FPS,
  HIGHLIGHT_SHEET_MAX_GRID,
  HIGHLIGHT_SHEET_MIN_CELL,
  HIGHLIGHT_SHEET_MIN_FPS,
  HIGHLIGHT_SHEET_NAME_PREFIX,
} from '../constants/highlight-ffmpeg.constants';
import {
  HIGHLIGHT_COMPLETENESS_MIN_TOLERANCE_MS,
  HIGHLIGHT_COMPLETENESS_TOLERANCE_PER_MILLE,
  HIGHLIGHT_SCAN_MAX_RANGE_MS,
} from '../constants/highlight-scan.constants';

function invalid(): HighlightError {
  return new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
}

function within(value: number, low: number, high: number): boolean {
  return Number.isFinite(value) && value >= low && value <= high;
}

export function assertHighlightRange(startMs: number, endMs: number): void {
  const ok =
    Number.isSafeInteger(startMs) &&
    Number.isSafeInteger(endMs) &&
    startMs >= 0 &&
    endMs > startMs &&
    endMs - startMs <= HIGHLIGHT_SCAN_MAX_RANGE_MS;
  if (!ok) throw invalid();
}

/** How many sheets a range makes under a layout. */
export function highlightSheetCount(layout: HighlightSheetLayout, lengthMs: number): number {
  const frames = Math.ceil((lengthMs / 1000) * layout.fps);
  return Math.ceil(frames / (layout.columns * layout.rows));
}

export function assertHighlightLayout(layout: HighlightSheetLayout, lengthMs: number): void {
  const { fps, columns, rows, cellWidth, cellHeight } = layout;
  const grid = [columns, rows].every(
    (value) => Number.isInteger(value) && within(value, 1, HIGHLIGHT_SHEET_MAX_GRID),
  );
  const cells = [cellWidth, cellHeight].every(
    (value) =>
      Number.isInteger(value) &&
      within(value, HIGHLIGHT_SHEET_MIN_CELL, HIGHLIGHT_SHEET_MAX_CELL) &&
      value % 2 === 0,
  );
  if (!grid || !cells || !within(fps, HIGHLIGHT_SHEET_MIN_FPS, HIGHLIGHT_SHEET_MAX_FPS)) {
    throw invalid();
  }
  if (highlightSheetCount(layout, lengthMs) > HIGHLIGHT_SHEET_MAX_COUNT) throw invalid();
}

export function assertHighlightFrameRequest(request: HighlightFrameRequest): void {
  const { timestampsMs, width } = request;
  const ok =
    Number.isInteger(width) &&
    within(width, HIGHLIGHT_FRAME_MIN_WIDTH, HIGHLIGHT_FRAME_MAX_WIDTH) &&
    timestampsMs.length <= HIGHLIGHT_MAX_FRAMES_PER_CALL &&
    timestampsMs.every(
      (atMs) => Number.isSafeInteger(atMs) && within(atMs, 0, HIGHLIGHT_SCAN_MAX_RANGE_MS),
    );
  if (!ok) throw invalid();
}

/** The wall-clock limit of a decode of `lengthMs` of source. */
export function highlightDecodeTimeoutMs(lengthMs: number): number {
  return Math.max(HIGHLIGHT_DECODE_MIN_TIMEOUT_MS, lengthMs * HIGHLIGHT_DECODE_TIMEOUT_FACTOR);
}

/** The name ffmpeg's `%05d` writes for sheet `index`. */
export function highlightSheetName(index: number): string {
  return `${HIGHLIGHT_SHEET_NAME_PREFIX}${String(index).padStart(HIGHLIGHT_SHEET_INDEX_DIGITS, '0')}.jpg`;
}

/** The source range sheet `index` of a pass starting at `startMs` covers. */
export function highlightSheetFile(
  index: number,
  path: string,
  layout: HighlightSheetLayout,
  range: { startMs: number; endMs: number },
): HighlightSheetFile {
  const perSheetMs = ((layout.columns * layout.rows) / layout.fps) * 1000;
  const startMs = Math.min(range.endMs, Math.round(range.startMs + index * perSheetMs));
  const endMs = Math.min(range.endMs, Math.round(range.startMs + (index + 1) * perSheetMs));
  return { index, startMs, endMs, path };
}

/** How far short of `expectedMs` a file or a decode may be: 5 s or 0.5%, whichever is more. */
export function highlightCompletenessToleranceMs(expectedMs: number): number {
  return Math.max(
    HIGHLIGHT_COMPLETENESS_MIN_TOLERANCE_MS,
    Math.ceil((expectedMs * HIGHLIGHT_COMPLETENESS_TOLERANCE_PER_MILLE) / 1000),
  );
}

/** Why a downloaded file cannot be used, or null. */
export function highlightSourceFileError(
  info: HighlightMediaFileInfo,
  limits: { expectedMs: number; maxSeconds: number; maxHeight: number; measuredDuration?: boolean },
): HighlightErrorCode | null {
  if (!info.hasVideo || info.width === null || info.height === null) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO;
  }
  const tolerance = highlightCompletenessToleranceMs(limits.expectedMs);
  // The file's length is its longest stream, so a picture that stops early (a vendor's file, 2026-12-13: 16 of 98
  // minutes of video under a whole sound track) is caught only by each stream's own stated length.
  const shortest = Math.min(
    info.durationMs,
    info.videoDurationMs ?? Number.POSITIVE_INFINITY,
    info.audioDurationMs ?? Number.POSITIVE_INFINITY,
  );
  if (shortest < limits.expectedMs - tolerance) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE;
  }
  if (info.durationMs > limits.maxSeconds * 1000 + tolerance) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG;
  }
  // A length we measured ourselves is what was priced: a longer file means the measure was wrong.
  if (limits.measuredDuration === true && info.durationMs > limits.expectedMs + tolerance) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED;
  }
  // The smaller side, so a portrait video is judged like a landscape one.
  const tooTall = Math.min(info.width, info.height) > limits.maxHeight;
  const bomb =
    info.width * info.height > HIGHLIGHT_MAX_PIXELS ||
    (info.framesPerSecond ?? 0) > HIGHLIGHT_MAX_FRAMES_PER_SECOND;
  return tooTall || bomb ? HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE : null;
}
