import { HIGHLIGHT_ANALYSIS_BLOCK_MINUTES } from '../../contracts/constants/highlight-engine.constants';
import {
  HIGHLIGHT_MODEL_MAX_IMAGE_BYTES,
  HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES,
} from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST } from '../constants/highlight-analysis.constants';
import type {
  HighlightAnalysisBlock,
  HighlightReadableSheet,
  HighlightTimeRange,
} from '../types/highlight-analysis.types';

/** One charge block for every 10 minutes of source, in whole seconds. */
export function planHighlightBlocks(durationMs: number): HighlightAnalysisBlock[] {
  const total = Math.ceil(durationMs / 1_000);
  const size = HIGHLIGHT_ANALYSIS_BLOCK_MINUTES * 60;
  const blocks: HighlightAnalysisBlock[] = [];
  for (let startSec = 0; startSec < total; startSec += size) {
    blocks.push({ startSec, endSec: Math.min(startSec + size, total) });
  }
  return blocks;
}

/**
 * The source minutes a block is charged for. The difference of the two ceilings adds up, over any
 * split of the source into blocks, to exactly ceil(source minutes): never more.
 */
export function highlightBlockMinutes(block: HighlightAnalysisBlock): number {
  return Math.ceil(block.endSec / 60) - Math.ceil(block.startSec / 60);
}

/** The source milliseconds the ranges cover: an overlap counts once, a gap not at all. */
export function highlightCoveredMs(ranges: readonly HighlightTimeRange[]): number {
  const ordered = [...ranges].sort((first, second) => first.startMs - second.startMs);
  let covered = 0;
  let reachedMs = 0;
  for (const { startMs, endMs } of ordered) {
    covered += Math.max(0, endMs - Math.max(startMs, reachedMs));
    reachedMs = Math.max(reachedMs, endMs);
  }
  return covered;
}

/**
 * What a block is due: its price times the share of its source the viewed sheets cover, rounded
 * down. The share is measured against the part of the block the source really has and never passes
 * 1, so the blocks of a job never add up to more than the estimate. A part SCAN missed and a sheet
 * that was not viewed are in no range, so they are not charged. A sheet that starts in a block and
 * ends in the next counts, whole, for the block it starts in.
 */
export function highlightAnalyzedDueMicroUsd(
  priceMicroUsd: bigint,
  coveredMs: number,
  block: HighlightAnalysisBlock,
  durationMs: number,
): bigint {
  const spanMs = Math.min(block.endSec * 1_000, durationMs) - block.startSec * 1_000;
  if (spanMs <= 0) return 0n;
  const viewedMs = Math.floor(Math.min(Math.max(0, coveredMs), spanMs));
  return (priceMicroUsd * BigInt(viewedMs)) / BigInt(spanMs);
}

/**
 * The sheets of a block grouped into requests: at most 8 images and 3 MB each, in time order. A
 * sheet too large for any request is left out and counts as not viewed.
 */
export function batchHighlightSheets(
  sheets: readonly HighlightReadableSheet[],
): HighlightReadableSheet[][] {
  const batches: HighlightReadableSheet[][] = [];
  let bytes = 0;
  const sendable = sheets
    .filter((sheet) => sheet.bytes <= HIGHLIGHT_MODEL_MAX_IMAGE_BYTES)
    .sort((first, second) => first.startMs - second.startMs);
  for (const sheet of sendable) {
    const batch = batches.at(-1);
    const fits =
      batch !== undefined &&
      batch.length < HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST &&
      bytes + sheet.bytes <= HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES;
    if (fits) {
      batch.push(sheet);
      bytes += sheet.bytes;
    } else {
      batches.push([sheet]);
      bytes = sheet.bytes;
    }
  }
  return batches;
}
