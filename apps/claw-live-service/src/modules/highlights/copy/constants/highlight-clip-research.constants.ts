// Per-clip research inside COPY (ADR-237 amendment, 2026-12-13): one web search and one platform
// text call per clip build a short fact sheet and search keywords, which the clip's copy call then
// reads. All of it is platform-paid and optional: a clip with no sheet keeps today's copy.

/** `research:R` runs before `clip:R` (R is the clip's rank). */
export const HIGHLIGHT_CLIP_RESEARCH_UNIT_PREFIX = 'research:';
/** The copy unit of a researched clip waits for the wave of research units. */
export const HIGHLIGHT_CLIP_RESEARCH_COPY_PHASE = 1;
// Every selected clip gets its own research (`highlightClipResearchCount`); the job's search ceiling
// (`maxSearchesPerJob`) is shared with RESEARCH and holds one search for each clip beside its own queries.

/** The platform call: its user prompt and its reply. */
export const HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS = 8_000;
export const HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS = 900;
export const HIGHLIGHT_CLIP_RESEARCH_TOPIC_CHARS = 200;
export const HIGHLIGHT_CLIP_RESEARCH_SPEECH_CHARS = 600;
export const HIGHLIGHT_CLIP_RESEARCH_SAFETY_CHARS = 200;

/** The search query: topic words, names the brief knows that this clip says, then the clip's own words. */
export const HIGHLIGHT_CLIP_QUERY_TOPIC_WORDS = 5;
export const HIGHLIGHT_CLIP_QUERY_TERMS = 3;
export const HIGHLIGHT_CLIP_QUERY_SPEECH_WORDS = 5;
export const HIGHLIGHT_CLIP_QUERY_SPEECH_SAMPLE_CHARS = 3_000;
export const HIGHLIGHT_CLIP_QUERY_WORD_SHORTEST_CHARS = 4;
export const HIGHLIGHT_CLIP_QUERY_WORD_LONGEST_CHARS = 24;
/** Brief names looked for in the clip's speech. */
export const HIGHLIGHT_CLIP_QUERY_BRIEF_TERMS = 40;
export const HIGHLIGHT_CLIP_QUERY_BRIEF_TERM_CHARS = 800;
export const HIGHLIGHT_CLIP_QUERY_WORD_PATTERN = /[\p{L}\p{N}]+/gu;

/** What a fact sheet may hold. */
export const HIGHLIGHT_CLIP_SHEET_FACTS = 5;
export const HIGHLIGHT_CLIP_SHEET_CLAIM_CHARS = 200;
export const HIGHLIGHT_CLIP_SHEET_KEYWORDS = 12;
export const HIGHLIGHT_CLIP_SHEET_KEYWORD_CHARS = 40;
export const HIGHLIGHT_CLIP_SHEET_KEYWORD_SHORTEST_CHARS = 2;
/** The words a claim shares with its own quote: a claim about something else is dropped. */
export const HIGHLIGHT_CLIP_SHEET_SHARED_WORDS = 2;
export const HIGHLIGHT_CLIP_SHEET_SHARED_WORD_SHORTEST_CHARS = 3;
/** What a keyword may not hold: it ends up inside a comma-separated tag string. */
export const HIGHLIGHT_CLIP_KEYWORD_BREAKERS_PATTERN = /[,#"<>@]/u;
/** Reply bounds, before anything is read. */
export const HIGHLIGHT_CLIP_REPLY_FACT_DRAFTS = 30;
export const HIGHLIGHT_CLIP_REPLY_KEYWORD_DRAFTS = 60;
export const HIGHLIGHT_CLIP_REPLY_TEXT_CHARS = 4_000;

/** What the copy prompt reads of the sheet. */
export const HIGHLIGHT_CLIP_SHEET_PROMPT_CHARS = 1_200;
export const HIGHLIGHT_CLIP_SHEET_LINE_CHARS = 260;
