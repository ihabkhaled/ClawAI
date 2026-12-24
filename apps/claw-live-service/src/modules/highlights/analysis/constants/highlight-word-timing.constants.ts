// Exact word times by forced alignment (ADR-247, amendment 2026-12-01). A small CTC speech model
// runs on the worker's own CPU and places the transcript's OWN words on the piece's audio. It never
// writes text. Anything that goes wrong leaves the row as it was.

/**
 * wav2vec2-base-960h, int8 ONNX (Apache-2.0). Baked into the image and checked against its SHA-256
 * there: see the Dockerfiles. The worker has no route out, so it is never downloaded at run time.
 */
export const HIGHLIGHT_WORD_TIMING_MODEL_PATH = '/opt/claw-models/highlight-word-timing/model.onnx';

/** The model's alphabet (its `vocab.json`); `|` separates words. Letters start at id 5. */
export const HIGHLIGHT_CTC_VOCABULARY: ReadonlyMap<string, number> = new Map(
  ['|', ...`ETAONIHSRDLUMWCFGYPBVK'XJQZ`].map((letter, index) => [letter, index + 4]),
);
export const HIGHLIGHT_CTC_VOCABULARY_SIZE = 32;
export const HIGHLIGHT_CTC_BLANK_ID = 0;
export const HIGHLIGHT_CTC_FIRST_LETTER_ID = 5;
export const HIGHLIGHT_CTC_WORD_MARK = '|';
/** A word with a letter or digit is spoken, even one the alphabet cannot spell. */
export const HIGHLIGHT_SPEAKABLE_PATTERN = /[\p{L}\p{N}]/u;

/** One score row covers 320 samples at 16 kHz. */
export const HIGHLIGHT_CTC_FRAME_MS = 20;
export const HIGHLIGHT_WORD_TIMING_SAMPLE_RATE = 16_000;

/** The only language the model reads, and the only one measured. */
export const HIGHLIGHT_WORD_TIMING_LANGUAGE = 'en';
export const HIGHLIGHT_LATIN_LETTER_PATTERN = /\p{Script=Latin}/gu;
export const HIGHLIGHT_ANY_LETTER_PATTERN = /\p{L}/gu;
/** Under this share of Latin letters a row labelled English is not trusted. */
export const HIGHLIGHT_WORD_TIMING_MIN_LATIN_SHARE = 0.9;

export const HIGHLIGHT_WORD_TIMING_MIN_AUDIO_MS = 500;
/** A whole chunk is at most 29 s; the model's memory grows with the length. */
export const HIGHLIGHT_WORD_TIMING_MAX_AUDIO_MS = 30_000;

/** One CPU thread: this is what the cost per source hour was measured with. */
export const HIGHLIGHT_WORD_TIMING_THREADS = 1;
/** One piece, the model's first load included. A 12 s piece takes about 1.5 s on one core. */
export const HIGHLIGHT_WORD_TIMING_PIECE_TIMEOUT_MS = 30_000;
/** All of one TRANSCRIBE unit's pieces, waiting for the queue included. */
export const HIGHLIGHT_WORD_TIMING_UNIT_BUDGET_MS = 60_000;
/** The aligner process ends after this long idle, which frees the model's memory. */
export const HIGHLIGHT_WORD_TIMING_IDLE_MS = 60_000;
/** After this many failures in a row the aligner rests, so a broken one costs no more time. */
export const HIGHLIGHT_WORD_TIMING_MAX_FAILURES = 3;
export const HIGHLIGHT_WORD_TIMING_REST_MS = 600_000;
export const HIGHLIGHT_WORD_TIMING_HEAP_MB = 256;

// Word times a speech vendor returned with its transcript (gemini-transcribe-1, Groq Whisper). They
// are matched to the stored text's own words; anything that does not fit is left to the aligner above.

/** A vendor may spell a word twice or merge two: the next word is looked for this far ahead. */
// invariant(unit): the width of a spelling difference between two readings of one sentence.
export const HIGHLIGHT_PROVIDER_WORD_LOOKAHEAD = 3;
/** What is not part of a spoken word: everything but letters and digits. */
export const HIGHLIGHT_NOT_SPOKEN_PATTERN = /[^\p{L}\p{N}]+/gu;
