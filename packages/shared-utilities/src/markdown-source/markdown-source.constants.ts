/** invariant(wire): CommonMark lets any ASCII punctuation be backslash-escaped. */
export const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/gu;
export const LINE_BREAK = /\r\n|\r|\n/gu;
export const BACKTICK_RUN = /`+/gu;
/** invariant(wire): a CommonMark fence is at least three backticks. */
export const MIN_FENCE_BACKTICKS = 3;
export const NON_BREAKING_SPACE_ENTITY = '&nbsp;';
export const TAB_WIDTH = 4;
