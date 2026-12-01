/**
 * Warning lines the answering model reads (chat prints `bundle.warnings` with the
 * evidence; thread authors read the whole bundle). Fixed text, host names, numbers
 * and known unit codes only: never a word of page text, so a page cannot write an
 * instruction into the part of the prompt that is not fenced.
 */
export const VALIDATION_COPIES_NOTE =
  'Evidence check: {HOSTS} carry the same text. Count them as one source, not as separate confirmations.';
export const VALIDATION_DISAGREEMENT_NOTE =
  'Evidence check: sources appear to report different figures on one point ({SIDES}). If they measure the same thing, tell the user they disagree and cite each; do not silently pick one.';
/** A disagreement only a model saw (ADR-252): hosts only, and it says who saw it. */
export const VALIDATION_MODEL_DISAGREEMENT_NOTE =
  'Evidence check: a model comparing the sources thinks {HOSTS} may say opposite things on one point. This was not checked by code: read both sources, and if they really disagree, tell the user and cite each.';
export const VALIDATION_MAX_MODEL_DISAGREEMENT_NOTES = 1;
export const VALIDATION_MAX_NOTE_HOSTS = 5;
export const VALIDATION_MAX_DISAGREEMENT_NOTES = 2;
export const VALIDATION_MAX_SIDES = 3;
export const VALIDATION_MAX_FIGURES_PER_SIDE = 2;
/** A host name printed in a note must be exactly this shape. */
export const VALIDATION_SAFE_HOST_PATTERN = /^[a-z0-9.-]{3,80}$/u;

export const CITATION_MAX_PER_REQUEST = 50;
export const CITATION_QUOTE_MAX_CHARS = 600;
export const CITATION_URL_MAX_CHARS = 2_048;
/** A quote part shorter than this (normalised) proves nothing. */
export const CITATION_MIN_QUOTE_CHARS = 8;
/** Stored source rows read for one check. */
export const CITATION_MAX_SOURCE_ROWS = 100;
