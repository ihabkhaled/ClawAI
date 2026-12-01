// A full stop whose time was measured by forced alignment (ADR-247). These are the limits the
// evaluator in `scripts/qa/highlight-cut-eval/` scored: change them only by scoring again.

/** A split closer than this to a row edge is the row edge itself. */
export const HIGHLIGHT_WORD_STOP_MIN_PART_MS = 200;

/** A pause this far outside a part still tells where its voice starts or stops. */
export const HIGHLIGHT_WORD_STOP_PAUSE_REACH_MS = 600;

/** More stops than a 29 s row can hold. */
export const HIGHLIGHT_WORD_STOP_MAX_PER_ROW = 100;

/** A word that ends a sentence. Latin marks only: the aligner reads English alone. */
export const HIGHLIGHT_WORD_STOP_SENTENCE_END_PATTERN = /[.?!…]["'”’)\]]{0,4}$/u;
