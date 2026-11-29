import type { HighlightPauseReason, HighlightRenditionAspect } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightFrameSize } from './highlight-render.types';
import type {
  highlightCaptionDocumentSchema,
  highlightCaptionPhraseSchema,
  highlightCaptionReplySchema,
} from '../schemas/highlight-caption.schema';

export type HighlightCaptionPhrase = z.infer<typeof highlightCaptionPhraseSchema>;
export type HighlightCaptionDocument = z.infer<typeof highlightCaptionDocumentSchema>;
export type HighlightCaptionReply = z.infer<typeof highlightCaptionReplySchema>;

/** A phrase with the language its speech is in, or null when it cannot be told. */
export type HighlightSpokenPhrase = HighlightCaptionPhrase & {
  language: string | null;
};

/** One phrase to translate; `id` is its position in the clip. */
export type HighlightCaptionLineToTranslate = {
  id: number;
  text: string;
};

/** One on-screen cue: at most two wrapped lines. */
export type HighlightCaptionCue = {
  startMs: number;
  endMs: number;
  lines: string[];
};

/** The most graphemes of one caption line, per output shape. */
export type HighlightCaptionLineLimits = {
  portrait: number;
  landscape: number;
};

export type HighlightCaptionLayout = {
  fontShare: number;
  marginLeftShare: number;
  marginRightShare: number;
  marginBottomShare: number;
};

export type HighlightAssInput = {
  cues: readonly HighlightCaptionCue[];
  language: string;
  aspect: HighlightRenditionAspect;
  frame: HighlightFrameSize;
};

export type HighlightCaptionOutcome =
  | { paused: null; captions: HighlightCaptionDocument }
  | { paused: HighlightPauseReason; captions: null };

export type HighlightTranslationOutcome =
  /** `lines` maps a phrase id to its translation; ids that could not be translated are absent. */
  { paused: null; lines: Map<number, string> } | { paused: HighlightPauseReason; lines: null };
