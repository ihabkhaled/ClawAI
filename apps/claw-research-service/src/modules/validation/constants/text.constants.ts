/** Words per shingle. */
export const SYNDICATION_SHINGLE_WORDS = 5;
/** A text with fewer shingles than this is too short to judge as a copy. */
export const SYNDICATION_MIN_SHINGLES = 25;
/** Share of the shorter text's shingles found in the longer one that makes it the same story. */
export const SYNDICATION_CONTAINMENT_THRESHOLD = 0.6;
/** Shingles kept per source, so a 32,000-character page cannot make the comparison unbounded. */
export const SYNDICATION_MAX_SHINGLES = 4_000;

/** The code point of zero in each decimal-digit block read as numbers. */
export const DECIMAL_DIGIT_ZEROS: readonly number[] = [
  0x0030, 0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6,
  0x0d66, 0x0de6, 0x0e50, 0x0ed0, 0x0f20, 0x1040, 0xff10,
];
export const ANY_DECIMAL_DIGIT_PATTERN = /\p{Nd}/gu;
/** Arabic harakat and tatweel, soft hyphen, zero-width and bidi marks: spelling noise that changes no word. */
export const TEXT_NOISE_PATTERN =
  /[\u0610-\u061A]|[\u064B-\u065F]|\u0670|[\u06D6-\u06ED]|[\u0640\u00AD\u200B\u200C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]|\u200D/gu;
export const TEXT_DOUBLE_QUOTE_PATTERN =
  /[\u201C\u201D\u201E\u201F\u00AB\u00BB\u300C\u300D\u300E\u300F]/gu;
export const TEXT_SINGLE_QUOTE_PATTERN = /[\u2018\u2019\u201A\u201B\u2039\u203A`\u00B4]/gu;
export const TEXT_DASH_PATTERN = /[\u2010-\u2015\u2212]/gu;
export const TEXT_WHITESPACE_PATTERN = /\s+/gu;
/** A quote may be cut with an ellipsis; each part must appear, in order. */
export const TEXT_ELLIPSIS_PATTERN = /\[\.\.\.\]|\.\.\.|\u2026/gu;
/** Sentence ends in the scripts research reads (Latin, CJK, Arabic, Devanagari) and line breaks. */
export const SENTENCE_END_PATTERN =
  /(?<=[.!?\u061F\u06D4\u0964])\s+|(?<=[\u3002\uFF01\uFF1F])|[\r\n]+/u;
/** Scripts written without spaces between words; they are split by `Intl.Segmenter`. */
export const UNSPACED_SCRIPT_PATTERN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/** Letters, digits and combining marks form one word. */
export const WORD_PATTERN = /[\p{L}\p{M}\p{N}]+/gu;
