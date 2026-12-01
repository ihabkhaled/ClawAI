import {
  HIGHLIGHT_CLOCK_STAMP_CHARS,
  HIGHLIGHT_CLOCK_STAMP_MIN_COUNT,
  HIGHLIGHT_CLOCK_STAMP_PATTERN,
  HIGHLIGHT_CLOCK_STAMP_UNIT_PATTERN,
  HIGHLIGHT_DOUBLE_SPACE_PATTERN,
  HIGHLIGHT_GLUED_CLOCK_PATTERN,
} from '../constants/highlight-clock-stamp.constants';

/** The stamps in a text, the ones glued together included. */
export function countHighlightClockStamps(text: string): number {
  const glued = (text.match(HIGHLIGHT_GLUED_CLOCK_PATTERN) ?? []).reduce(
    (sum, run) => sum + run.length / HIGHLIGHT_CLOCK_STAMP_CHARS,
    0,
  );
  return glued + (text.match(HIGHLIGHT_CLOCK_STAMP_PATTERN)?.length ?? 0);
}

/**
 * A chunk's words without the running clock speech-to-text sometimes writes into them. One lone
 * stamp is left alone: it may be a time somebody said. A chunk heard in pieces passes `found`, the
 * stamps of the whole chunk.
 */
export function stripHighlightClockStamps(
  text: string,
  found: number = countHighlightClockStamps(text),
): string {
  return found < HIGHLIGHT_CLOCK_STAMP_MIN_COUNT
    ? text
    : text
        .replaceAll(HIGHLIGHT_GLUED_CLOCK_PATTERN, ' ')
        .replaceAll(HIGHLIGHT_CLOCK_STAMP_UNIT_PATTERN, ' ')
        .replaceAll(HIGHLIGHT_CLOCK_STAMP_PATTERN, ' ')
        .replaceAll(HIGHLIGHT_DOUBLE_SPACE_PATTERN, ' ')
        .trim();
}
