import { z } from 'zod';

import {
  HIGHLIGHT_CAPTION_LINE_MAX_CHARS,
  HIGHLIGHT_CAPTION_MAX_LINES,
} from '../constants/highlight-caption-text.constants';

/**
 * What a clip speech port answers. It is another package's output, so it is checked before it is
 * read: pieces in source milliseconds, in the bounds a stored transcript line has.
 */
export const highlightHeardPiecesSchema = z
  .array(
    z.object({
      startMs: z.number().int().min(0),
      endMs: z.number().int().min(0),
      text: z.string().max(HIGHLIGHT_CAPTION_LINE_MAX_CHARS),
      language: z.string().max(32).nullable().optional(),
      pauses: z.unknown().optional(),
      wordStops: z.unknown().optional(),
    }),
  )
  .max(HIGHLIGHT_CAPTION_MAX_LINES);
