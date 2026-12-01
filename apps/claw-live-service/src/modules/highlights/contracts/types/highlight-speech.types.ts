import type { HighlightTextEnding } from '../enums/highlight-text-ending.enum';

/** Words with the part of the source they are spoken in, in milliseconds. */
export type HighlightTimedText = {
  startMs: number;
  endMs: number;
  text: string;
};

/** A stretch of a chunk's audio with no voice in it, measured by TRANSCRIBE. Source milliseconds. */
export type HighlightPause = {
  startMs: number;
  endMs: number;
};

/**
 * A stored speech-to-text chunk. `pauses` is the stored Json: absent or null for a transcript from
 * before pauses were measured.
 */
export type HighlightSpeechSegment = HighlightTimedText & {
  pauses?: unknown;
  /** The stored Json of measured full stops (`highlightWordStopsSchema`); absent = not aligned. */
  wordStops?: unknown;
};

/** A stop that fits its row: `next` is the index of the first word after it. */
export type HighlightWordSplit = {
  next: number;
  stopMs: number;
  goMs: number;
};

/** A full stop inside a row, timed by forced alignment. `tail` counts the words after it. */
export type HighlightWordStop = {
  tail: number;
  /** Where the last word before the stop ends, and where the next one starts. Source ms. */
  stopMs: number;
  goMs: number;
};

/**
 * One sentence of the transcript. A `clean` edge is where punctuation and a measured pause agree (or
 * a long silence), so a clip may be cut there. An edge that is not clean is only an estimate.
 */
export type HighlightSentenceLine = HighlightTimedText & {
  cleanStart: boolean;
  cleanEnd: boolean;
};

/** A sentence with every other field of the segment it came from. */
export type HighlightLineOf<T extends HighlightSpeechSegment> = Omit<T, 'pauses' | 'wordStops'> &
  HighlightSentenceLine;

/** A stretch of speech with no clean place to cut inside it. */
export type HighlightSpeechSpan = {
  startMs: number;
  endMs: number;
};

/** One piece of a chunk's text, up to and including its punctuation. */
export type HighlightTextUnit = {
  text: string;
  /** Letters and digits in it. */
  weight: number;
  ending: HighlightTextEnding;
};

/** A place in a chunk's text where the speaker may stop. */
export type HighlightTextBoundary = {
  /** Letters and digits of the chunk before this place. */
  weightBefore: number;
  isSentence: boolean;
};

/** The part of a chunk where its words are spoken, with the pauses inside it. */
export type HighlightVoicedWindow = {
  startMs: number;
  endMs: number;
  inner: readonly HighlightPause[];
  /** A pause was measured before the first word, or after the last. */
  pausedBefore: boolean;
  pausedAfter: boolean;
};

/** A chunk made ready: its text pieces, where it is spoken and whether pauses were measured. */
export type HighlightPreparedChunk = {
  units: readonly HighlightTextUnit[];
  window: HighlightVoicedWindow;
  measured: boolean;
  /** The source milliseconds of the chunk's audio. */
  startMs: number;
  endMs: number;
};

/** A measured pause at its place on the voiced time line (pauses taken out). */
export type HighlightPauseSpot = {
  at: number;
  pause: HighlightPause;
};

/** A place in the text whose second on the voiced time line is known. */
export type HighlightPauseAnchor = {
  weight: number;
  at: number;
};

/** A boundary placed in time: where speech stops and where it goes on. */
export type HighlightPlacedBoundary = {
  stopMs: number;
  goMs: number;
  clean: boolean;
};
