import { z } from 'zod';

import {
  HIGHLIGHT_DESCRIPTION_INPUT_MAX_CHARS,
  HIGHLIGHT_TAGS_INPUT_MAX_CHARS,
  HIGHLIGHT_TITLE_INPUT_MAX_CHARS,
} from '../constants/highlight-text.constants';

export const highlightUpdateClipBodySchema = z
  .strictObject({
    copyVersion: z.number().int().min(1),
    title: z.string().max(HIGHLIGHT_TITLE_INPUT_MAX_CHARS).optional(),
    description: z.string().max(HIGHLIGHT_DESCRIPTION_INPUT_MAX_CHARS).optional(),
    tags: z.string().max(HIGHLIGHT_TAGS_INPUT_MAX_CHARS).optional(),
  })
  .refine(
    (body) => body.title !== undefined || body.description !== undefined || body.tags !== undefined,
    'provide a title, a description or tags',
  );
