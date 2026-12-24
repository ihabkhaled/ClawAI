import { HIGHLIGHT_WHOLE_SOURCE_SLACK_MS } from '../constants/highlight-ranking.constants';
import type { HighlightSpan } from '../types/highlight-selection.types';

/**
 * True when the span is the whole source: the user's own complete short video. An advert or a
 * sponsor read is skipped inside a longer video, but a video that is wholly the advert is the
 * content the user brought, so it is never refused for being one.
 */
export function isHighlightWholeSource(span: HighlightSpan, durationMs: number): boolean {
  return (
    durationMs > 0 &&
    span.startMs <= HIGHLIGHT_WHOLE_SOURCE_SLACK_MS &&
    span.endMs >= durationMs - HIGHLIGHT_WHOLE_SOURCE_SLACK_MS
  );
}
