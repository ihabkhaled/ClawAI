import { z } from 'zod';

import { HIGHLIGHT_SENTENCE_MAX_PAUSES } from '../constants/highlight-sentence.constants';

const offset = z.number().int().min(0);

/** `highlight_transcript_segments.pauses`. */
export const highlightPausesSchema = z
  .array(z.object({ startMs: offset, endMs: offset }))
  .max(HIGHLIGHT_SENTENCE_MAX_PAUSES);
