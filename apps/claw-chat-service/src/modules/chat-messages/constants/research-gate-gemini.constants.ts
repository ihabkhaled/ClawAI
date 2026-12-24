// The research gate's last backup: Gemini, dialled only when every earlier model of the admin's list failed.

/** The router's name for Google's Gemini in an assistant-model row (`RouterProvider.GEMINI`). */
export const RESEARCH_GATE_GEMINI_PROVIDER = 'GEMINI';

/** connector-service keeps the Gemini key under this provider name. */
export const RESEARCH_GATE_GEMINI_CONNECTOR = 'GEMINI';

/** Gemini's OpenAI-compatible surface: the same wire shape as every other chat-completions provider. */
export const RESEARCH_GATE_GEMINI_COMPLETIONS_PATH = '/chat/completions';

/** The connector's stored base URL names the compatible surface when it ends with this. */
export const RESEARCH_GATE_GEMINI_COMPATIBLE_SUFFIX = '/openai';

/** The catalogue spells a Gemini id `models/<name>`; the wire wants the bare name. */
export const RESEARCH_GATE_GEMINI_CATALOG_PREFIX = 'models/';

/**
 * Providers whose models run on the operator's own hardware: the only ones a local-only turn may dial
 * (the router's `OLLAMA` is the local runtime, and `OLLAMA_CLOUD` is hosted). Anything not listed here is a
 * cloud model, so a provider added later is refused on a private turn until someone says it is local.
 */
export const RESEARCH_GATE_ON_PREMISE_PROVIDERS: ReadonlySet<string> = new Set([
  'OLLAMA',
  'local-ollama',
  'LLAMACPP',
  'local-llamacpp',
]);

/**
 * Whose spend a backup Gemini call is recorded under. The gate takes no user: it is a helper the platform pays
 * for, so the record carries this fixed name instead of a person (auth-service keeps it beside the hidden-thinking
 * records, ADR-267: tokens the platform paid for and billed to nobody).
 */
export const RESEARCH_GATE_SPEND_USER_ID = 'platform:research-gate';

/** The `context` column of that record: which surface the platform paid for. */
export const RESEARCH_GATE_SPEND_CONTEXT = 'RESEARCH_GATE_BACKUP';
