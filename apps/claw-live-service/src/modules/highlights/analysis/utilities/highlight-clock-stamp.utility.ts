import {
  HIGHLIGHT_CLOCK_STAMP_MIN_COUNT,
  HIGHLIGHT_CLOCK_STAMP_PATTERN,
  HIGHLIGHT_CLOCK_STAMP_UNIT_PATTERN,
  HIGHLIGHT_DOUBLE_SPACE_PATTERN,
} from '../constants/highlight-clock-stamp.constants';

/**
 * A chunk's words without the running clock speech-to-text sometimes writes into them. One lone
 * stamp is left alone: it may be a time somebody said.
 */
export function stripHighlightClockStamps(text: string): string {
  const found = text.match(HIGHLIGHT_CLOCK_STAMP_PATTERN)?.length ?? 0;
  return found < HIGHLIGHT_CLOCK_STAMP_MIN_COUNT
    ? text
    : text
        .replaceAll(HIGHLIGHT_CLOCK_STAMP_UNIT_PATTERN, ' ')
        .replaceAll(HIGHLIGHT_CLOCK_STAMP_PATTERN, ' ')
        .replaceAll(HIGHLIGHT_DOUBLE_SPACE_PATTERN, ' ')
        .trim();
}
