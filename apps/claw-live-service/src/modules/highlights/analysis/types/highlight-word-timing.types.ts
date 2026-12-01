/** One letter the model must hear. `id` null = a word it cannot spell (digits): any letter. */
export type HighlightCtcLabel = {
  id: number | null;
  /** The word the letter belongs to; null for the mark between two words. */
  token: number | null;
};

/** The frames each label was heard in. */
export type HighlightCtcPath = {
  first: readonly (number | undefined)[];
  last: readonly (number | undefined)[];
};

/** When one word is spoken, in milliseconds from the start of the audio. */
export type HighlightWordTime = {
  startMs: number;
  endMs: number;
};

export type HighlightAlignRequest = {
  id: number;
  /** 16 kHz mono, -1 to 1. */
  samples: Float32Array;
  tokens: string[];
};

/** `words` has one entry per token, null where the token has no time; null when nothing fits. */
export type HighlightAlignReply = {
  id: number;
  /** The model could not run; not the same as words that did not fit the audio. */
  failed: boolean;
  words: (HighlightWordTime | null)[] | null;
};

export type HighlightCtcScores = {
  /** One row of letter scores per frame, flat. */
  logits: Float32Array;
  frames: number;
};

/** The loaded alignment model. */
export type HighlightCtcModel = (samples: Float32Array) => Promise<HighlightCtcScores>;

/** A running aligner process. */
export type HighlightAlignerChild = {
  send: (request: HighlightAlignRequest) => boolean;
  onReply: (listener: (reply: unknown) => void) => void;
  /** Called once, when the process ends or cannot be started. */
  onExit: (listener: () => void) => void;
  kill: () => void;
};
