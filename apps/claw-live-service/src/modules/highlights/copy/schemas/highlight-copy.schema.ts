import { z } from 'zod';

import {
  HIGHLIGHT_COPY_RAW_DESCRIPTION_MAX_CHARS,
  HIGHLIGHT_COPY_RAW_TAG_MAX_CHARS,
  HIGHLIGHT_COPY_RAW_TAGS_MAX_CHARS,
  HIGHLIGHT_COPY_RAW_TAGS_MAX_ITEMS,
  HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS,
} from '../constants/highlight-copy.constants';

/**
 * The lead pick's reply. Only these three fields are read, so a model cannot set a visibility, a
 * price, a path or an account. No transform: a stored reply is validated again on a replay. Every
 * string is cleaned before it is stored.
 */
export const highlightCopyEnvelopeSchema = z.object({
  title: z.string().min(1).max(HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS),
  description: z.string().max(HIGHLIGHT_COPY_RAW_DESCRIPTION_MAX_CHARS).default(''),
  tags: z
    .union([
      z
        .array(z.string().max(HIGHLIGHT_COPY_RAW_TAG_MAX_CHARS))
        .max(HIGHLIGHT_COPY_RAW_TAGS_MAX_ITEMS),
      z.string().max(HIGHLIGHT_COPY_RAW_TAGS_MAX_CHARS),
    ])
    .default([]),
});

/** The result a COPY unit stores. `copy` is null when the template text stays. */
export const highlightCopyResultSchema = z.object({
  clipId: z.string().min(1).max(128),
  copy: z
    .object({
      title: z.string().min(1).max(400),
      description: z.string().max(5_000),
      tags: z.string().max(500),
    })
    .nullable(),
});

/**
 * `sheet` is what the clip's research unit found. It is read again through its own schema and
 * dropped when it does not pass: a clip never loses its copy because of a bad sheet.
 */
export const highlightCopyInputSchema = z.object({
  clipId: z.string().min(1).max(128),
  sheet: z.unknown().optional(),
});
