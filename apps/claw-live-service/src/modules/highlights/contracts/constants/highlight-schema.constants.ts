// Value sets and size limits of the JSON a stage stores in a Json column (research brief,
// observation events, candidate evidence and details, vote details). The schemas in
// contracts/schemas use them. A reader validates with `safeParse` and treats a failure as "absent":
// all of it is model output, so none of it is trusted.

/** What the video is about, as RESEARCH identifies it. */
export const HIGHLIGHT_BRIEF_CATEGORIES = [
  'GAME',
  'SPORT',
  'NEWS',
  'TECH',
  'PERSON',
  'EVENT',
  'ENTERTAINMENT',
  'EDUCATION',
  'OTHER',
] as const;
/** READY: built; PARTIAL: some searches failed; LOW_CONFIDENCE: the topic stayed uncertain; SKIPPED: none. */
export const HIGHLIGHT_BRIEF_STATUSES = ['READY', 'PARTIAL', 'LOW_CONFIDENCE', 'SKIPPED'] as const;
export const HIGHLIGHT_BRIEF_ENTITY_KINDS = [
  'PLAYER',
  'CHARACTER',
  'TEAM',
  'PERSON',
  'PRODUCT',
  'MAP',
  'WEAPON',
  'ORG',
  'EVENT',
] as const;
/** SINGLE: one host; MULTI: two different hosts; OFFICIAL: an official source. */
export const HIGHLIGHT_BRIEF_CORROBORATIONS = ['SINGLE', 'MULTI', 'OFFICIAL'] as const;
/** How soon a fact goes stale: a BREAKING fact never reaches a title on its own. */
export const HIGHLIGHT_BRIEF_VOLATILITIES = ['STABLE', 'PATCH', 'BREAKING'] as const;

export const HIGHLIGHT_BRIEF_MAX_GLOSSARY = 60;
export const HIGHLIGHT_BRIEF_MAX_ENTITIES = 80;
export const HIGHLIGHT_BRIEF_MAX_RULES = 25;
export const HIGHLIGHT_BRIEF_MAX_GREAT_PLAYS = 25;
export const HIGHLIGHT_BRIEF_MAX_FACTS = 30;
export const HIGHLIGHT_BRIEF_MAX_ALIASES = 6;
export const HIGHLIGHT_BRIEF_MAX_TOPIC_CHARS = 200;
export const HIGHLIGHT_BRIEF_MAX_TERM_CHARS = 80;
export const HIGHLIGHT_BRIEF_MAX_MEANING_CHARS = 200;
export const HIGHLIGHT_BRIEF_MAX_NOTE_CHARS = 160;
export const HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS = 240;
/**
 * The stored brief (JSON text, UTF-8 bytes) is at most this many. highlightResearchBriefSchema rejects
 * a larger one, so the writer trims the brief to fit before it stores it.
 */
export const HIGHLIGHT_BRIEF_MAX_BYTES = 64 * 1024;

/** One observed event inside an analysis window. */
export const HIGHLIGHT_OBSERVATION_MAX_EVENTS = 40;
export const HIGHLIGHT_OBSERVATION_MAX_TAGS = 8;
export const HIGHLIGHT_OBSERVATION_MAX_TAG_CHARS = 40;
export const HIGHLIGHT_OBSERVATION_MAX_WHY_CHARS = 240;
/** Sweep intensity: 0 = nothing, 9 = peak. */
export const HIGHLIGHT_OBSERVATION_MAX_INTENSITY = 9;

/** Where a candidate's evidence second comes from. */
export const HIGHLIGHT_EVIDENCE_SOURCES = ['SIGNAL', 'SPEECH', 'SCREEN', 'SWEEP', 'JUDGE'] as const;
export const HIGHLIGHT_CANDIDATE_MAX_EVIDENCE = 12;
export const HIGHLIGHT_EVIDENCE_MAX_NOTE_CHARS = 160;
export const HIGHLIGHT_CANDIDATE_MAX_DROP_REASON_CHARS = 120;
/** A judge's per-dimension score. */
export const HIGHLIGHT_VOTE_MAX_DIMENSION_SCORE = 10;
export const HIGHLIGHT_VOTE_MAX_WHY_CHARS = 240;

/** The stored clip explanation (highlightStoredExplanationSchema). */
export const HIGHLIGHT_EXPLANATION_REASON_MAX_CHARS = 600;
export const HIGHLIGHT_EXPLANATION_NOTE_MAX_CHARS = 160;
export const HIGHLIGHT_EXPLANATION_MAX_EVIDENCE = 12;
export const HIGHLIGHT_EXPLANATION_MAX_JURORS = 5;
