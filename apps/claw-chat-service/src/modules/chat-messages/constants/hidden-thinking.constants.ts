export const PERPLEXITY_PROVIDER = 'PERPLEXITY';

/** Perplexity's models that report their thinking outside both the completion and the total. */
export const PERPLEXITY_DEEP_RESEARCH_MODEL = /(?:^|\/)sonar-deep-research/i;

/** A Gemini model by its id, bare or with a vendor prefix (`google/gemini-3-flash`). */
export const GEMINI_MODEL_ID = /(?:^|\/)gemini-/i;
