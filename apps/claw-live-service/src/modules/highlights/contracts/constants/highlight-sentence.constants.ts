// How a transcript chunk is split into sentences and where each one is spoken. A boundary is trusted
// for a cut only when punctuation and a measured pause agree.

/** The full stops of the languages we caption: Latin, CJK, Arabic, Urdu and Devanagari. */
export const HIGHLIGHT_SENTENCE_MARKS: ReadonlySet<string> = new Set([
  '.',
  '?',
  '!',
  '…',
  '。',
  '？',
  '！',
  '؟',
  '۔',
  '।',
  '॥',
]);
export const HIGHLIGHT_CLAUSE_MARKS: ReadonlySet<string> = new Set([
  ',',
  ';',
  ':',
  '،',
  '؛',
  '、',
  '，',
  '；',
  '：',
]);
/** Marks that end a unit even with no space after them (scripts written without spaces). */
export const HIGHLIGHT_UNSPACED_MARKS: ReadonlySet<string> = new Set([
  '。',
  '？',
  '！',
  '、',
  '，',
  '；',
  '：',
]);
/** Quotes and brackets that belong to the sentence they close. */
export const HIGHLIGHT_CLOSING_MARKS: ReadonlySet<string> = new Set([
  '"',
  "'",
  ')',
  ']',
  '”',
  '’',
  '»',
  '」',
  '』',
  '）',
]);
export const HIGHLIGHT_LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;
export const HIGHLIGHT_LETTER_PATTERN = /\p{L}/u;
export const HIGHLIGHT_LOWERCASE_PATTERN = /\p{Ll}/u;
/** The full stop after one of these, or after a single capital letter, ends no sentence. */
export const HIGHLIGHT_ABBREVIATIONS: ReadonlySet<string> = new Set(
  'dr mr mrs ms prof sen rep gov gen col lt capt sgt st mt vs'.split(' '),
);
export const HIGHLIGHT_ABBREVIATION_MAX_CHARS = 4;

/** Characters of one chunk read, and the places in it that may be matched to a pause. */
export const HIGHLIGHT_SENTENCE_TEXT_MAX_CHARS = 4_000;
export const HIGHLIGHT_SENTENCE_MAX_BOUNDARIES = 80;
export const HIGHLIGHT_SENTENCE_MAX_PAUSES = 200;

/** A pause this close to a chunk's edge is the silence before or after its words. */
export const HIGHLIGHT_SENTENCE_EDGE_SLACK_MS = 250;
/** With at least this share of chunks holding a full stop, the transcript is punctuated. */
export const HIGHLIGHT_PUNCTUATED_CHUNK_SHARE = 0.2;
/** A gap between two chunks this long is a boundary whatever the text says. */
export const HIGHLIGHT_SENTENCE_LONG_GAP_MS = 1_000;
/** Without any measured pauses (an older transcript), only such a gap between chunks counts. */
export const HIGHLIGHT_SENTENCE_UNMEASURED_GAP_MS = 300;

/** A pause is matched to a place in the text at most this far from where the place is expected. */
export const HIGHLIGHT_ALIGN_MAX_DRIFT_MS = 3_500;
export const HIGHLIGHT_ALIGN_DRIFT_SCALE_MS = 1_500;
/** Leaving a sentence end or a comma without a pause costs this much. */
export const HIGHLIGHT_ALIGN_SKIP_SENTENCE = 1;
export const HIGHLIGHT_ALIGN_SKIP_CLAUSE = 0.3;
/** A longer pause is more likely the end of a sentence than of a clause. */
export const HIGHLIGHT_ALIGN_SENTENCE_BONUS = 1;
export const HIGHLIGHT_ALIGN_CLAUSE_BONUS = 0.5;
export const HIGHLIGHT_ALIGN_PAUSE_BONUS_PER_SECOND = 2;
export const HIGHLIGHT_ALIGN_PAUSE_BONUS_MAX_MS = 1_500;
/**
 * A sentence end matched to a pause is not trusted for a cut when a clearly longer pause this close
 * was left without a sentence: the speaker most likely stopped there instead (a slow list did).
 */
export const HIGHLIGHT_ALIGN_RIVAL_WINDOW_MS = 2_000;
export const HIGHLIGHT_ALIGN_RIVAL_LONGER = 1.2;
/**
 * A matched pause must also lie where the matches on either side put it (its own match left out). A
 * speaker who runs through a full stop otherwise had it moved onto a pause inside the next sentence.
 */
export const HIGHLIGHT_ALIGN_MAX_DEVIATION_MS = 1_200;
/** A shorter gap is a hesitation as often as a stop between sentences: never a place to cut. */
export const HIGHLIGHT_SENTENCE_CLEAN_PAUSE_MS = 300;

/** Speech with no punctuation at all is split only at a pause this long. */
export const HIGHLIGHT_PHRASE_PAUSE_MS = 700;
/** Shorter unpunctuated text is one phrase. */
export const HIGHLIGHT_PHRASE_MIN_WEIGHT = 60;
