import { z } from 'zod';

import {
  HIGHLIGHT_CAPTION_LINE_MAX_CHARS,
  HIGHLIGHT_CAPTION_MAX_LINES,
} from '../constants/highlight-caption-text.constants';
import {
  HIGHLIGHT_CAPTION_DOCUMENT_VERSION,
  HIGHLIGHT_CAPTION_TRANSLATION_BATCH,
  HIGHLIGHT_CAPTION_TRANSLATION_MAX_CHARS,
} from '../constants/highlight-caption-translation.constants';

/** One phrase of a clip, with times in milliseconds from the start of the clip. */
export const highlightCaptionPhraseSchema = z.strictObject({
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  text: z.string().min(1).max(HIGHLIGHT_CAPTION_LINE_MAX_CHARS),
});

const languageCode = z.string().regex(/^[a-z]{2,3}$/u);

/** `highlight_clips.captions`: the cues burned in and offered as SubRip, before line wrapping. */
export const highlightCaptionDocumentSchema = z.strictObject({
  version: z.literal(HIGHLIGHT_CAPTION_DOCUMENT_VERSION),
  /** The job's output language. */
  targetLanguage: languageCode,
  /** The language the cues are really in. */
  language: languageCode,
  translated: z.boolean(),
  /** True when a translation was needed and could not be had: the cues are the original speech. */
  translationFailed: z.boolean(),
  cues: z.array(highlightCaptionPhraseSchema).max(HIGHLIGHT_CAPTION_MAX_LINES),
});

/** The translation model's reply. Model output: bounded here, then cleaned like any caption text. */
export const highlightCaptionReplySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.number().int().min(0).max(HIGHLIGHT_CAPTION_MAX_LINES),
        text: z.string().max(HIGHLIGHT_CAPTION_TRANSLATION_MAX_CHARS),
      }),
    )
    .max(HIGHLIGHT_CAPTION_TRANSLATION_BATCH),
});
