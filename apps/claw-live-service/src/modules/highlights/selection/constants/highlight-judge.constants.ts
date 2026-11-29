import {
  HIGHLIGHT_CANDIDATES_PER_BATCH,
  HIGHLIGHT_JUDGE_CALL_MAX_IMAGES,
  HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
} from '../../contracts/constants/highlight-model-call.constants';
// JUDGE: the user's picks score the shortlist blind. The call sizes are the ones the estimate the
// user approved assumes (billing's estimate constants); they are imported, never copied, so the two
// cannot drift.

export const HIGHLIGHT_JUDGE_BATCH_SIZE = HIGHLIGHT_CANDIDATES_PER_BATCH;
export const HIGHLIGHT_JUDGE_MAX_IMAGES = HIGHLIGHT_JUDGE_CALL_MAX_IMAGES;
export const HIGHLIGHT_JUDGE_MAX_OUTPUT_TOKENS = HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS;
export const HIGHLIGHT_JUDGE_MAX_PROMPT_CHARS = HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS;

export const HIGHLIGHT_JUDGE_UNIT_PATTERN = /^model:(\d{1,2}):batch:(\d{1,3})$/u;
export const HIGHLIGHT_SELECT_UNIT_KEY = 'select';
export const HIGHLIGHT_SELECT_PHASE = 1;
export const HIGHLIGHT_JUDGE_CALLS_PER_PICK = 2;
export const HIGHLIGHT_JUDGE_MAX_CONCURRENCY = 10;
/**
 * A pick qualifies when at least this share of its own batches is done, or when it lost no more
 * than HIGHLIGHT_JUDGE_MAX_LOST_BATCHES of them (and judged at least one). The second rule keeps
 * one provider error from failing a paid job that has fewer than ten batches.
 */
export const HIGHLIGHT_JUDGE_MIN_BATCH_SHARE = 0.9;
export const HIGHLIGHT_JUDGE_MAX_LOST_BATCHES = 1;
export const HIGHLIGHT_JUDGE_SHARE_EPSILON = 1e-9;

/** Reply bounds. */
export const HIGHLIGHT_JUDGE_MAX_REPLY_ITEMS = 40;
export const HIGHLIGHT_JUDGE_MAX_RAW_WHY_CHARS = 1_000;
export const HIGHLIGHT_JUDGE_MAX_SECOND = 1_000_000;
/** A reply must score at least this share of its batch, else the gateway asks once more. */
export const HIGHLIGHT_JUDGE_MIN_SCORED_SHARE = 0.5;
export const HIGHLIGHT_JUDGE_MAX_EVIDENCE_SECONDS = 6;
/** Evidence may sit this far outside the cut it supports. */
export const HIGHLIGHT_JUDGE_EVIDENCE_SLACK_MS = 2_000;

/** Prompt budget. */
export const HIGHLIGHT_JUDGE_PROMPT_SAFETY_CHARS = 200;
export const HIGHLIGHT_JUDGE_CONTEXT_MS = 15_000;
export const HIGHLIGHT_JUDGE_BRIEF_MAX_CHARS = 3_000;
export const HIGHLIGHT_JUDGE_NOTE_MAX_CHARS = 500;
export const HIGHLIGHT_JUDGE_LINE_MAX_CHARS = 300;
export const HIGHLIGHT_JUDGE_BRIEF_TERMS = 20;
export const HIGHLIGHT_JUDGE_BRIEF_PLAYS = 10;
export const HIGHLIGHT_JUDGE_BRIEF_RULES = 6;
export const HIGHLIGHT_JUDGE_BRIEF_ENTITIES = 20;
export const HIGHLIGHT_JUDGE_SPEECH_SHARE = 0.65;
export const HIGHLIGHT_JUDGE_MAX_SPEECH_LINES = 3_000;
export const HIGHLIGHT_JUDGE_MAX_OBSERVATIONS = 600;

export const HIGHLIGHT_JPEG_SIGNATURE_HEX = 'ffd8ff';
