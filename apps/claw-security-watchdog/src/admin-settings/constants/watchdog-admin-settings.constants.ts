// Watchdog admin-settings: shared bounds and literals. Keep every magic
// number used by the DTOs, services and tests pointed at this one file.

// A role is a free-form slug (the AI-analysis pipeline owns the actual role
// list — triage, deep-analysis, false-positive-check, escalation-summary,
// and whatever it adds later) rather than a closed enum here, so this admin
// surface never needs a redeploy when the pipeline adds a role. Format only
// is enforced: lowercase, digits, hyphens, 2-64 characters.
// The alternated groups never share a character class (hyphen is excluded from [a-z0-9]), so
// there is no backtracking ambiguity; callers also check WATCHDOG_MODEL_ROLE_MAX_LENGTH first.
// eslint-disable-next-line security/detect-unsafe-regex
export const WATCHDOG_MODEL_ROLE_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const WATCHDOG_MODEL_ROLE_MIN_LENGTH = 2;
export const WATCHDOG_MODEL_ROLE_MAX_LENGTH = 64;

// Shown in the admin picker as suggestions only — not a membership check.
export const WATCHDOG_SUGGESTED_MODEL_ROLES: readonly string[] = [
  'triage',
  'deep-analysis',
  'false-positive-check',
  'escalation-summary',
];

// "Up to 3 fallback levels per role" (owner brief, 2026-12-05).
export const WATCHDOG_MAX_FALLBACKS = 3;

export const WATCHDOG_CONNECTOR_MIN_LENGTH = 1;
export const WATCHDOG_CONNECTOR_MAX_LENGTH = 128;
export const WATCHDOG_MODEL_MIN_LENGTH = 1;
export const WATCHDOG_MODEL_MAX_LENGTH = 256;

// Admin hosting default (owner brief): Ollama Cloud is the cheap default;
// local Ollama, llama.cpp, OpenAI or any other existing connector are all
// valid picks. This is a label only — the connector picker UI validates the
// connector actually exists; this service does not maintain a connector list.
export const WATCHDOG_DEFAULT_CONNECTOR = 'OLLAMA_CLOUD';

// Flipping WATCHDOG_AUTO_ACTION_ENABLED on is a real production-risk
// decision (the auto-action pathway can act on the live system without a
// human in the loop), so the admin must retype this exact phrase to turn it
// ON. Turning it OFF never requires confirmation.
export const WATCHDOG_AUTO_ACTION_CONFIRMATION_PHRASE = 'ENABLE AUTO ACTION';

// Env var the auto-action agent reads today. The DB-level toggle this module
// owns is the source of truth once set; this name exists only so the admin
// settings page can show the operator which env var it is shadowing.
export const WATCHDOG_AUTO_ACTION_ENV_VAR = 'WATCHDOG_AUTO_ACTION_ENABLED';

// Fixed path of the self-protection heartbeat endpoint other agents built.
// Read-only display only — this module does not own or implement that route.
export const WATCHDOG_HEARTBEAT_PATH = '/health/heartbeat';

// Singleton document id for the toggles collection: there is exactly one row.
export const WATCHDOG_SETTINGS_SINGLETON_ID = 'watchdog-settings-singleton';
