/**
 * Questions an answer asks before it can go on (rich answers, stage 6).
 *
 * The model ends its reply with one fenced block in this language. It is a plain text format, so the answer
 * still streams and every provider can use it: no tool call, no second paid call. The server reads the block,
 * gives every question and option its own id and stores it; the model never supplies an id.
 */
export const QUESTION_FENCE_LANGUAGE = 'claw-questions';

/** Version of the `metadata.blocks` envelope this service writes. */
export const MESSAGE_BLOCKS_VERSION = 1;

export const TEXT_BLOCK_KIND = 'text';
export const QUESTIONS_BLOCK_KIND = 'questions';

// invariant(wire): the longest block body the parser reads; a longer one stays a code block.
export const QUESTION_BLOCK_MAX_CHARS = 40_000;
// invariant(wire): ceilings of one question's strings; a longer string is cut, not refused.
export const QUESTION_HEADER_MAX_CHARS = 60;
// invariant(wire): shape of the block or message contract both ends agree on.
export const QUESTION_TEXT_MAX_CHARS = 500;
// invariant(wire): shape of the block or message contract both ends agree on.
export const QUESTION_OPTION_LABEL_MAX_CHARS = 120;
// invariant(wire): shape of the block or message contract both ends agree on.
export const QUESTION_OPTION_DESCRIPTION_MAX_CHARS = 240;
// invariant(wire): what one request may carry at all; the live limits are registry settings and are lower.
export const QUESTION_HARD_MAX = 30;
// invariant(wire): shape of the block or message contract both ends agree on.
export const QUESTION_OPTION_HARD_MAX = 10;
// invariant(wire): shape of the block or message contract both ends agree on.
export const QUESTION_OTHER_HARD_MAX = 10_000;
// invariant(wire): shape of the block or message contract both ends agree on.
export const QUESTION_ID_MAX_CHARS = 16;

/** A question needs at least this many options to be a choice. */
// invariant(wire): shape of the block or message contract both ends agree on.
export const QUESTION_MIN_OPTIONS = 2;

/** Option letters of the plain-text form; long enough for QUESTION_OPTION_HARD_MAX. */
export const QUESTION_OPTION_LETTERS = 'ABCDEFGHIJ';

/** Language-neutral mark of the recommended option in the stored text. */
export const QUESTION_RECOMMENDED_MARK = '★';

/** Bidirectional embedding, override and isolate controls: they can make a label read as something else. */
export const QUESTION_BIDI_CONTROL_PATTERN = /[\u202A-\u202E\u2066-\u2069]/gu;

export const QUESTION_SET_NOT_FOUND_CODE = 'QUESTION_SET_NOT_FOUND';
export const QUESTION_ANSWER_INVALID_CODE = 'QUESTION_ANSWER_INVALID';
