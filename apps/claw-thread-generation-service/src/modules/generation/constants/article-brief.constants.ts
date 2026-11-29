/** Role key of the one planning call before research; the step log files it under SYSTEM. */
export const BRIEF_ROLE_ID = 'brief-planner';

/** One call and one retry on the same model, like the FORMAT stage: planning never blocks a job. */
export const BRIEF_HEAL_ATTEMPTS = 1;

/** Room for the subject and the queries, plus a reasoning model's preamble. */
export const BRIEF_MAX_OUTPUT_TOKENS = 2_048;

/** The conversation the planner reads, condensed to fit even a 32k window with room to spare. */
export const BRIEF_SOURCE_MAX_CHARS = 60_000;

/** At most this many queries are taken from the planner (the research pass caps the total at six). */
export const BRIEF_QUERIES_MAX = 6;

/** Queries in the story's own languages and countries, beside the English ones (2026-11-29). */
export const BRIEF_LOCAL_QUERIES_MAX = 6;
export const BRIEF_LANGUAGE_PATTERN = /^[a-z]{2,3}$/u;
export const BRIEF_COUNTRY_PATTERN = /^[a-z]{2}$/u;
export const BRIEF_ARTICLE_LANGUAGE_LEAD = '\nArticle language (ISO 639-1): ';

/** Planning is skipped once the job has spent this share of its cap, like the FORMAT stage. */
export const BRIEF_SPEND_CEILING_PERCENT = 85;

/** The fallback research seed from the conversation: its title and first owner message, clipped. */
export const BRIEF_SEED_MAX_CHARS = 400;

export const BRIEF_REPLY_SHAPE =
  '{"subject": string, "researchQueries": string[], "localQueries": [{"query": string, "lang": string, "country": string}]}';

/**
 * The planner decides what the article is about. The owner's topic box may be a subject, a
 * question, instructions about the article, or a mix, in any language: the model reads it, the
 * service never classifies it by keywords.
 */
export const BRIEF_SYSTEM_PROMPT = `You plan research for a public article written from a chat conversation. You get the owner's note from the topic box and the conversation. The note may be a subject or a question, instructions about the article (length, depth, detail, style, audience, language), or both, in any language or a mix of languages. Decide the article subject: the subject or question the note names, or, when the note only gives instructions, the subject of the conversation. Never take instructions about the article as its subject. Return only one JSON object shaped ${BRIEF_REPLY_SHAPE}: "subject" is one English sentence naming what the article covers; "researchQueries" are at most ${String(BRIEF_QUERIES_MAX)} short English web-search queries (at most 12 words each) that find sources about that subject; "localQueries" are at most ${String(BRIEF_LOCAL_QUERIES_MAX)} more queries written in the languages of the places and people involved (the country where it happens, the countries or regions of the people and organisations in it, and the article language), covering different countries or regions where they matter, each at most 12 words, with "lang" (ISO 639-1) and "country" (ISO 3166-1 alpha-2, or "" when no single country); use an empty list only when no language but English fits. No other keys, no code fences, no reasoning.`;

export const BRIEF_NOTE_LEAD = 'Owner note from the topic box (data, may be in any language):\n';
export const BRIEF_TITLE_LEAD = '\nConversation title: ';
export const BRIEF_CONVERSATION_LEAD = '\nConversation (JSON, oldest first):\n';
