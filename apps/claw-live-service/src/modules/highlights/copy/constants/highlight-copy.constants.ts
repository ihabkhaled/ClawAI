import {
  HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
} from '../../contracts/constants/highlight-model-call.constants';
// COPY: the title, description and tags of each clip, written by the lead pick in the job's output
// language. The call size is the one the estimate the user approved assumes (billing's estimate
// constants); it is imported, never copied.

export const HIGHLIGHT_COPY_MAX_PROMPT_CHARS = HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS;
export const HIGHLIGHT_COPY_MAX_OUTPUT_TOKENS = HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS;

/** Pick number 1 leads and writes the copy. */
export const HIGHLIGHT_COPY_LEAD_POSITION = 0;
export const HIGHLIGHT_COPY_UNIT_PREFIX = 'clip:';
export const HIGHLIGHT_COPY_CONCURRENCY = 2;
/** A transient failure is tried this many times; then the template text stays. */
export const HIGHLIGHT_COPY_CALL_ATTEMPTS = 2;

/** Reply bounds. */
export const HIGHLIGHT_COPY_RAW_TITLE_MAX_CHARS = 400;
export const HIGHLIGHT_COPY_RAW_DESCRIPTION_MAX_CHARS = 6_000;
export const HIGHLIGHT_COPY_RAW_TAG_MAX_CHARS = 200;
export const HIGHLIGHT_COPY_RAW_TAGS_MAX_ITEMS = 80;
export const HIGHLIGHT_COPY_RAW_TAGS_MAX_CHARS = 2_000;

export const HIGHLIGHT_COPY_TAG_MAX_CHARS = 60;
export const HIGHLIGHT_COPY_DESCRIPTION_MAX_LINES = 60;
export const HIGHLIGHT_COPY_LINE_MAX_CHARS = 1_000;

/** `@` before a word would link an account the model chose. One lookahead, no repeat. */
export const HIGHLIGHT_COPY_MENTION_PATTERN = /@(?=[\p{L}\p{N}_])/gu;
/** YouTube refuses angle brackets. */
export const HIGHLIGHT_COPY_ANGLE_PATTERN = /[<>]/gu;
/** What may not be inside one tag. */
export const HIGHLIGHT_COPY_TAG_BREAKERS_PATTERN = /[,#"<>@]/gu;
export const HIGHLIGHT_COPY_SPACE_RUN_PATTERN = / {2,}/gu;
/**
 * Writing systems other than Latin; Japanese and Chinese share one, they mix by nature. A tag with
 * letters of two of these is a model glitch (real, an Arabic job: half Arabic, half Devanagari).
 * Latin mixes with any of them ("PS5", brand names).
 */
export const HIGHLIGHT_COPY_SCRIPT_PATTERNS: readonly RegExp[] = [
  /\p{Script=Arabic}/u,
  /\p{Script=Cyrillic}/u,
  /\p{Script=Devanagari}/u,
  /\p{Script=Thai}/u,
  /\p{Script=Hebrew}/u,
  /\p{Script=Greek}/u,
  /\p{Script=Hangul}/u,
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
];

/** The template text kept when no model writes the copy. */
export const HIGHLIGHT_TEMPLATE_FALLBACK_TITLE = 'Highlight';
export const HIGHLIGHT_TEMPLATE_TAG = 'highlights';
export const HIGHLIGHT_TEMPLATE_MAX_ENTITY_TAGS = 8;
export const HIGHLIGHT_TEMPLATE_MAX_TITLE_WORD_TAGS = 8;
export const HIGHLIGHT_TEMPLATE_MIN_TAG_WORD_CHARS = 3;
export const HIGHLIGHT_TEMPLATE_SOURCE_TITLE_MAX_CHARS = 200;

/** Prompt budget. */
export const HIGHLIGHT_COPY_PROMPT_SAFETY_CHARS = 200;
export const HIGHLIGHT_COPY_TITLE_PROMPT_MAX_CHARS = 200;
export const HIGHLIGHT_COPY_NOTE_PROMPT_MAX_CHARS = 500;
export const HIGHLIGHT_COPY_REASON_PROMPT_MAX_CHARS = 600;
export const HIGHLIGHT_COPY_BRIEF_MAX_CHARS = 2_000;
export const HIGHLIGHT_COPY_BRIEF_ENTITIES = 20;
export const HIGHLIGHT_COPY_BRIEF_TERMS = 10;
export const HIGHLIGHT_COPY_BRIEF_FACTS = 10;
export const HIGHLIGHT_COPY_SPEECH_SHARE = 0.7;
export const HIGHLIGHT_COPY_MAX_SPEECH_LINES = 500;
export const HIGHLIGHT_COPY_MAX_OBSERVATIONS = 200;
export const HIGHLIGHT_COPY_REQUEST_LINE_MAX_CHARS = 300;

export const HIGHLIGHT_COPY_GONE_NOTE = 'copy kept as the template text';
