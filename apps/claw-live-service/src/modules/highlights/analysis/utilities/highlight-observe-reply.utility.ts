import {
  HIGHLIGHT_OBSERVATION_MAX_INTENSITY,
  HIGHLIGHT_OBSERVATION_MAX_TAG_CHARS,
  HIGHLIGHT_OBSERVATION_MAX_TAGS,
  HIGHLIGHT_OBSERVATION_MAX_WHY_CHARS,
} from '../../contracts/constants/highlight-schema.constants';
import {
  type HighlightObservationEvent,
  highlightObservationEventSchema,
} from '../../contracts/schemas/highlight-observation-event.schema';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import { highlightObserveEventDraftSchema } from '../schemas/highlight-observe-reply.schema';
import type { HighlightTimeRange } from '../types/highlight-analysis.types';
import { strongestHighlightEvents } from './highlight-signal-detect.utility';

/** One event of a reply: clamped to the viewed range, its text cleaned, checked by the contract. */
function toEvent(item: unknown, range: HighlightTimeRange): HighlightObservationEvent | null {
  const draft = highlightObserveEventDraftSchema.safeParse(item);
  if (!draft.success) return null;
  const { fromSecond, toSecond, intensity } = draft.data;
  const from = Math.round(fromSecond * 1_000);
  const to = Math.round(toSecond * 1_000);
  // An event wholly outside what the model was shown is an invention.
  if (to < from || to < range.startMs || from > range.endMs) return null;
  const event = highlightObservationEventSchema.safeParse({
    fromMs: Math.max(range.startMs, from),
    toMs: Math.min(range.endMs, to),
    tags: draft.data.tags
      .map((tag) => cleanHighlightText(tag, HIGHLIGHT_OBSERVATION_MAX_TAG_CHARS))
      .filter((tag) => tag !== '')
      .slice(0, HIGHLIGHT_OBSERVATION_MAX_TAGS),
    intensity: Math.min(HIGHLIGHT_OBSERVATION_MAX_INTENSITY, Math.max(0, Math.round(intensity))),
    why: cleanHighlightText(draft.data.why, HIGHLIGHT_OBSERVATION_MAX_WHY_CHARS),
  });
  return event.success ? event.data : null;
}

/** The events a vision model reported, as they may be stored. A bad one is dropped on its own. */
export function toHighlightObservationEvents(
  items: readonly unknown[],
  range: HighlightTimeRange,
): HighlightObservationEvent[] {
  return strongestHighlightEvents(items.flatMap((item) => toEvent(item, range) ?? []));
}
