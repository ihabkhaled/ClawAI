import { z } from 'zod';

import { HIGHLIGHT_WORD_STOP_MAX_PER_ROW } from '../constants/highlight-word-stop.constants';

const offset = z.number().int().min(0);

/** `highlight_transcript_segments.word_stops`. */
export const highlightWordStopsSchema = z
  .array(z.object({ tail: z.number().int().min(1), stopMs: offset, goMs: offset }))
  .max(HIGHLIGHT_WORD_STOP_MAX_PER_ROW);
