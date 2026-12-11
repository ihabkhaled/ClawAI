/** AI analysis of alerts (ADR-282). Off until an admin turns it on; it only ever writes text. */
export const AI_PROVIDERS = ['GEMINI', 'OPENAI'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_DEFAULT_PROVIDER: AiProvider = 'GEMINI';
export const AI_DEFAULT_MODEL = 'gemini-3.1-flash-lite';
export const AI_DEFAULT_DAILY_CAP_USD = 0.5;
/** Set above flash-lite's list price on purpose: the cap must err toward stopping early. */
export const AI_DEFAULT_INPUT_USD_PER_MILLION = 1;
export const AI_DEFAULT_OUTPUT_USD_PER_MILLION = 5;
export const AI_MIN_DAILY_CAP_USD = 0.01;
export const AI_MAX_DAILY_CAP_USD = 20;
export const AI_MAX_USD_PER_MILLION = 200;
/** A second limit that holds even if the prices entered are wrong. */
export const AI_MAX_CALLS_PER_DAY = 200;

/** Includes the hidden thinking tokens some models bill as output. */
export const AI_MAX_OUTPUT_TOKENS = 4_096;
/** More than the longest prompt can be (every field sent is capped). The frontend uses the same two. */
export const AI_MAX_PROMPT_TOKENS = 2_000;
export const AI_AUTO_TICK_MS = 60_000;
export const AI_AUTO_PER_TICK = 3;
export const AI_CALL_TIMEOUT_MS = 45_000;
export const AI_CONFIG_TIMEOUT_MS = 5_000;
export const AI_MAX_REPLY_BYTES = 64 * 1024;
export const AI_RECENT_ANALYSES = 50;

/** The longest an immediate alert email waits for its explanation before it leaves without one. */
export const AI_EMAIL_WAIT_MS = 10_000;
/** After one wait ran out, later emails do not wait this long: a slow model must not queue alerts. */
export const AI_EMAIL_PAUSE_MS = 5 * 60_000;
/** The longest a message waits to read a stored explanation. */
export const AI_EMAIL_READ_TIMEOUT_MS = 2_000;

export const AI_FIELD_MAX = 300;
export const AI_EXPLANATION_MAX = 1_200;
export const AI_STEP_MAX = 300;
export const AI_MAX_STEPS = 5;

export const AI_SETTINGS_COLLECTION = 'watchdog_ai_settings';
export const AI_SETTINGS_ID = 'alert-analysis';
export const AI_USAGE_COLLECTION = 'watchdog_ai_usage';
export const AI_ANALYSES_COLLECTION = 'watchdog_ai_analyses';

export const AI_DEFAULT_BASE_URLS: Record<AiProvider, string> = {
  GEMINI: 'https://generativelanguage.googleapis.com/v1beta/openai',
  OPENAI: 'https://api.openai.com/v1',
};
export const CONNECTOR_CONFIG_PATH = '/api/v1/internal/connectors/config';
