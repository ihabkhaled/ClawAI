import { highlightScanSheetsSchema } from '../schemas/highlight-analysis-unit.schema';
import type {
  HighlightAnalysisBlock,
  HighlightStoredSheet,
} from '../types/highlight-analysis.types';

/**
 * The sweep sheets that start inside a block, from the stored SCAN results, in time order. A sheet
 * belongs to exactly one block, so no frame is paid for twice.
 */
export function highlightSheetsOfBlock(
  scanResults: readonly unknown[],
  block: HighlightAnalysisBlock,
): HighlightStoredSheet[] {
  return scanResults
    .flatMap((result) => {
      const parsed = highlightScanSheetsSchema.safeParse(result);
      return parsed.success ? parsed.data.sheets : [];
    })
    .filter(
      (sheet) => sheet.startMs >= block.startSec * 1_000 && sheet.startMs < block.endSec * 1_000,
    )
    .sort((first, second) => first.startMs - second.startMs);
}
