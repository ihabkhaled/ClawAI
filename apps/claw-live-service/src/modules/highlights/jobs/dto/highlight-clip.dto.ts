import {
  HIGHLIGHT_CLIP_EDIT_MAX_MS,
  HIGHLIGHT_CLIP_EDIT_MIN_MS,
  HighlightClipFraming,
  HighlightRenditionAspect,
} from '@claw/shared-types';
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

/** `POST highlights/clips/:id/edits`. Whether the range fits this video is the service's check. */
export const highlightClipEditBodySchema = z
  .strictObject({
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(0),
    aspect: z.enum(HighlightRenditionAspect),
    framing: z.enum(HighlightClipFraming),
    captions: z.boolean(),
  })
  .refine((body) => {
    const length = body.endMs - body.startMs;
    return length >= HIGHLIGHT_CLIP_EDIT_MIN_MS && length <= HIGHLIGHT_CLIP_EDIT_MAX_MS;
  }, 'the clip length is out of bounds');
