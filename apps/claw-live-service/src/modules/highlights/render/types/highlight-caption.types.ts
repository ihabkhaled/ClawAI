import type { HighlightPauseReason, HighlightRenditionAspect } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightFrameSize } from './highlight-render.types';
import type {
  highlightCaptionCorrectionReplySchema,
  highlightCaptionDocumentSchema,
  highlightCaptionPhraseSchema,
  highlightCaptionReplySchema,
} from '../schemas/highlight-caption.schema';

export type HighlightCaptionPhrase = z.infer<typeof highlightCaptionPhraseSchema>;
export type HighlightCaptionDocument = z.infer<typeof highlightCaptionDocumentSchema>;
export type HighlightCaptionReply = z.infer<typeof highlightCaptionReplySchema>;
export type HighlightCaptionCorrectionReply = z.infer<typeof highlightCaptionCorrectionReplySchema>;

/** A silence inside a phrase, in milliseconds from the start of the clip. */
export type HighlightPhrasePause = {
  startMs: number;
  endMs: number;
};

/**
 * A phrase with the language its speech is in, or null when it cannot be told. `pauses` are the
 * measured silences strictly inside it (absent when none were measured): cue splitting breaks there.
 */
export type HighlightSpokenPhrase = HighlightCaptionPhrase & {
  language: string | null;
  pauses?: readonly HighlightPhrasePause[];
};

/** The phrases that passed the script and intelligibility screen. */
export type HighlightScreenedPhrases = {
  kept: HighlightSpokenPhrase[];
  /** The script the clip is spoken in (`arabic`, `latin`, ...), or null when no script is clear. */
  family: string | null;
  dropped: number;
};

/** The reply of one correction call after validation, by line id. */
export type HighlightAcceptedCorrections = {
  /** id to its corrected text. */
  changed: Map<number, string>;
  dropped: Set<number>;
  /** Lines whose correction broke a rule: the heard line is kept (dropped when it was untrusted). */
  refused: Set<number>;
};

export type HighlightCorrectionOutcome = {
  phrases: HighlightSpokenPhrase[];
  /** A correction call stayed unusable after its retry: the heard lines were kept. */
  failed: boolean;
};

/** A stretch of a phrase between two silences, in milliseconds from the start of the clip. */
export type HighlightVoicedRun = {
  startMs: number;
  endMs: number;
};

/** Lines just outside the clip, for the correction prompt. */
export type HighlightCaptionContext = {
  before: string[];
  after: string[];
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
