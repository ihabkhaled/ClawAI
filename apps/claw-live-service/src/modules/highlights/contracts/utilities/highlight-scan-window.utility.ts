import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../constants/highlight-policy.constants';
import {
  HIGHLIGHT_SCAN_WINDOW_ALLOWANCE_MS,
  HIGHLIGHT_SCAN_WINDOW_BYTES,
  HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES,
} from '../constants/highlight-scan-window.constants';
import type { HighlightScanWindow } from '../types/highlight-scan-window.types';

/**
 * The ranges to scan: the whole file as one while the scanner can take it, else overlapping windows
 * from the first byte to the last.
 */
export function highlightScanWindows(sizeBytes: bigint): HighlightScanWindow[] {
  if (sizeBytes <= BigInt(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES)) {
    return [{ offset: 0n, length: sizeBytes }];
  }
  const windows: HighlightScanWindow[] = [];
  const step = HIGHLIGHT_SCAN_WINDOW_BYTES - HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES;
  for (let offset = 0n; ; offset += step) {
    const left = sizeBytes - offset;
    const isLast = left <= HIGHLIGHT_SCAN_WINDOW_BYTES;
    windows.push({ offset, length: isLast ? left : HIGHLIGHT_SCAN_WINDOW_BYTES });
    if (isLast) return windows;
  }
}

/** What a check of a file this size may take beyond the time of one scan. */
export function highlightScanExtraMs(sizeBytes: bigint): number {
  return (highlightScanWindows(sizeBytes).length - 1) * HIGHLIGHT_SCAN_WINDOW_ALLOWANCE_MS;
}
