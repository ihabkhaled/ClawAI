/** Gemini 2.5 is steered by a thinking token budget, later models by a level word. */
export const GEMINI_BUDGET_MODEL_PATTERN = /gemini-2\.5/iu;

// invariant(protocol): Google's documented mapping of an effort word to a Gemini 2.5 thinking budget
export const GEMINI_THINKING_BUDGET_BY_EFFORT: ReadonlyMap<string, number> = new Map([
  ['none', 0],
  ['minimal', 1024],
  ['low', 1024],
  ['medium', 8192],
  ['high', 24_576],
  ['xhigh', 24_576],
  ['max', 24_576],
]);
