import type { HighlightPolicyConfig } from '@claw/shared-types';

/**
 * One stretch of speech heard again, in SOURCE milliseconds (the same clock as a stored transcript
 * line), at most 12 seconds long. `pauses` and `wordStops` are the stored Json shapes of measured
 * silences and forced-alignment full stops (`highlightPausesSchema`, `highlightWordStopsSchema`);
 * leave them out when they were not measured.
 */
export type HighlightHeardPiece = {
  startMs: number;
  endMs: number;
  text: string;
  /** What the speech model reported (`ar`, `ar-EG`, `Arabic`), or null. */
  language?: string | null;
  pauses?: unknown;
  wordStops?: unknown;
};

/** What the clip is heard with: the admin's clip speech chain, the title and the research terms. */
export type HighlightClipSpeechRequest = {
  jobId: string;
  userId: string;
  clipId: string;
  /** The clip's range in the source, in milliseconds. */
  startMs: number;
  endMs: number;
  /** A language or dialect hint from research (`ar`, `eventLanguage`), or null. */
  languageHint: string | null;
  /** The job title and the research glossary terms and names: cleaned, bounded, plain text. */
  title: string | null;
  terms: readonly string[];
  policy: HighlightPolicyConfig;
  /**
   * The lease generation of the unit that asks, which only names the partial file of the clip's audio
   * (the media tool's rule for every written file). Absent: the adapter picks its own number.
   */
  generation?: number;
  signal: AbortSignal;
};

/**
 * The clip heard again by a better speech model (the policy's clip chain), so its captions are
 * built from words that were heard once more instead of the whole-video transcript. Provided under
 * HIGHLIGHT_CLIP_SPEECH_PORT. It never throws for a model that is down: it answers `null`, and RENDER
 * then captions the stored transcript exactly as before. An empty list is read the same way.
 */
export type HighlightClipSpeechPort = {
  hearClip(request: HighlightClipSpeechRequest): Promise<readonly HighlightHeardPiece[] | null>;
};
