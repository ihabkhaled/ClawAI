import { z } from 'zod';

import {
  HIGHLIGHT_OBSERVATION_MAX_EVENTS,
  HIGHLIGHT_OBSERVATION_MAX_INTENSITY,
  HIGHLIGHT_OBSERVATION_MAX_TAG_CHARS,
  HIGHLIGHT_OBSERVATION_MAX_TAGS,
  HIGHLIGHT_OBSERVATION_MAX_WHY_CHARS,
} from '../constants/highlight-schema.constants';
import { highlightPlainText } from './highlight-plain-text.schema';

/**
 * One event a vision model reported inside an analysis window. OBSERVE writes them to
 * `highlight_observations.events`; CANDIDATES (and the research refresh) read them. Offsets are
 * source milliseconds. A reader validates with `safeParse` and drops an invalid row. The tags and
 * the explanation are model output: plain text, bounded before they are scanned.
 */
export const highlightObservationEventSchema = z
  .object({
    fromMs: z.number().int().min(0),
    toMs: z.number().int().min(0),
    /** Free tags the model chose ("clutch", "laugh"); plain text, no link or markup. */
    tags: z
      .array(highlightPlainText(HIGHLIGHT_OBSERVATION_MAX_TAG_CHARS, 1))
      .max(HIGHLIGHT_OBSERVATION_MAX_TAGS),
    intensity: z.number().int().min(0).max(HIGHLIGHT_OBSERVATION_MAX_INTENSITY),
    why: highlightPlainText(HIGHLIGHT_OBSERVATION_MAX_WHY_CHARS),
  })
  .refine((event) => event.toMs >= event.fromMs, 'the event ends before it starts');

export const highlightObservationEventsSchema = z
  .array(highlightObservationEventSchema)
  .max(HIGHLIGHT_OBSERVATION_MAX_EVENTS);

export type HighlightObservationEvent = z.infer<typeof highlightObservationEventSchema>;
