// A running clock speech-to-text writes into the words: "00:00 minutes. 00:01 seconds. Voyager 1…"
// (seen on a real 31:46 job). Only two-digit zero minutes count, so a spoken "0:07 left" stays.
// Neither pattern has a nested or open repeat.

/** A stamp with the unit and full stop it brings: both go, or the full stop would end a sentence. */
export const HIGHLIGHT_CLOCK_STAMP_UNIT_PATTERN =
  /(?<![\d:])00:[0-5]\d\s(?:minute|minutes|second|seconds)\./gu;
export const HIGHLIGHT_CLOCK_STAMP_PATTERN = /(?<![\d:])00:[0-5]\d(?![\d:])/gu;
export const HIGHLIGHT_CLOCK_STAMP_MIN_COUNT = 2;
export const HIGHLIGHT_DOUBLE_SPACE_PATTERN = / {2,}/gu;
