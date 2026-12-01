// A running clock speech-to-text writes into the words: "00:00 minutes. 00:01 seconds. Voyager 1…"
// (seen on a real 31:46 job). Only two-digit zero minutes count, so a spoken "0:07 left" stays.
// No pattern has a nested repeat: the glued run repeats one fixed five-character stamp.

/** A stamp with the unit and full stop it brings: both go, or the full stop would end a sentence. */
export const HIGHLIGHT_CLOCK_STAMP_UNIT_PATTERN =
  /(?<![\d:])00:[0-5]\d\s(?:minute|minutes|second|seconds)\./gu;
export const HIGHLIGHT_CLOCK_STAMP_PATTERN = /(?<![\d:])00:[0-5]\d(?![\d:])/gu;
/** Two or more stamps with nothing between them ("echt00:0100:02", an Arabic game stream). */
export const HIGHLIGHT_GLUED_CLOCK_PATTERN = /(?:00:[0-5]\d){2,}/gu;
export const HIGHLIGHT_CLOCK_STAMP_CHARS = 5;
export const HIGHLIGHT_CLOCK_STAMP_MIN_COUNT = 2;
export const HIGHLIGHT_DOUBLE_SPACE_PATTERN = / {2,}/gu;
