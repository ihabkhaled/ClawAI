// The close look: which candidates share a unit, and how one candidate's sheet is laid out. Pure.

import type { HighlightSheetLayout } from '../../contracts/types/highlight-media.types';
import type { UnitSpec } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_LOOK_COLUMNS,
  HIGHLIGHT_LOOK_DIRECTORY_PREFIX,
  HIGHLIGHT_LOOK_FRAMES,
  HIGHLIGHT_LOOK_MIN_FPS,
  HIGHLIGHT_LOOK_PHASE,
  HIGHLIGHT_LOOK_ROWS,
  HIGHLIGHT_LOOK_UNIT_CANDIDATES,
  HIGHLIGHT_LOOK_UNIT_PREFIX,
} from '../constants/highlight-close-look.constants';

/**
 * One `look:N` unit for each run of 8 candidates, in key order. Deterministic: a resumed job plans
 * the same units, and a unit that already exists is not created again.
 */
export function planHighlightLookUnits(candidateKeys: readonly string[]): UnitSpec[] {
  const ordered = [...candidateKeys].sort();
  return Array.from(
    { length: Math.ceil(ordered.length / HIGHLIGHT_LOOK_UNIT_CANDIDATES) },
    (_unused, unit) => ({
      unitKey: `${HIGHLIGHT_LOOK_UNIT_PREFIX}${String(unit)}`,
      phase: HIGHLIGHT_LOOK_PHASE,
      input: {
        candidateKeys: ordered.slice(
          unit * HIGHLIGHT_LOOK_UNIT_CANDIDATES,
          (unit + 1) * HIGHLIGHT_LOOK_UNIT_CANDIDATES,
        ),
      },
    }),
  );
}

/** The work-folder name of one candidate's sheet. Candidate keys are lower case (`c01`). */
export function highlightLookDirectoryName(candidateKey: string): string {
  return `${HIGHLIGHT_LOOK_DIRECTORY_PREFIX}${candidateKey}`;
}

/**
 * 8 frames (4 x 2 cells) evenly spaced over the candidate's own seconds: the sheet's one image then
 * covers exactly `startMs` to `endMs`. Never slower than the sheet tool accepts.
 */
export function highlightLookLayout(
  span: { startMs: number; endMs: number },
  cell: { width: number; height: number },
): HighlightSheetLayout {
  const seconds = (span.endMs - span.startMs) / 1_000;
  return {
    fps: Math.max(HIGHLIGHT_LOOK_MIN_FPS, HIGHLIGHT_LOOK_FRAMES / seconds),
    columns: HIGHLIGHT_LOOK_COLUMNS,
    rows: HIGHLIGHT_LOOK_ROWS,
    cellWidth: cell.width,
    cellHeight: cell.height,
  };
}
