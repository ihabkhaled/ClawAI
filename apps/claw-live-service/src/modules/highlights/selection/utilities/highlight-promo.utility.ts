import {
  HIGHLIGHT_OUTRO_MAX_WINDOW_MS,
  HIGHLIGHT_OUTRO_MIN_WINDOW_MS,
  HIGHLIGHT_OUTRO_WINDOW_SHARE,
  HIGHLIGHT_PROMO_LINE_MAX_CHARS,
  HIGHLIGHT_PROMO_PATTERNS,
} from '../constants/highlight-promo.constants';
import type { HighlightSpan, HighlightSpeechLine } from '../types/highlight-selection.types';

export function isHighlightPromoLine(text: string): boolean {
  const bounded = text.slice(0, HIGHLIGHT_PROMO_LINE_MAX_CHARS).trim();
  return HIGHLIGHT_PROMO_PATTERNS.some((pattern) => pattern.test(bounded));
}

/**
 * The parts of the source no clip may touch: each outro, sponsor or call-to-action sentence, and
 * when one comes near the end, everything from it to the end (the end card).
 */
export function highlightPromoSpans(
  lines: readonly HighlightSpeechLine[],
  durationMs: number,
): HighlightSpan[] {
  const outroFrom =
    durationMs -
    Math.min(
      HIGHLIGHT_OUTRO_MAX_WINDOW_MS,
      Math.max(HIGHLIGHT_OUTRO_MIN_WINDOW_MS, durationMs * HIGHLIGHT_OUTRO_WINDOW_SHARE),
    );
  const spans: HighlightSpan[] = [];
  for (const line of lines) {
    if (!isHighlightPromoLine(line.text)) continue;
    if (line.startMs >= outroFrom) {
      spans.push({ startMs: line.startMs, endMs: durationMs });
      break;
    }
    spans.push({ startMs: line.startMs, endMs: line.endMs });
  }
  return spans;
}
