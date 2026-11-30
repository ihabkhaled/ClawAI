/** The literal held by the one active LivePolicyVersion row (emulated partial unique). */
export const LIVE_POLICY_ACTIVE_KEY = 'active';

/** How long a replica trusts its cached copy of the active policy. */
export const LIVE_POLICY_CACHE_MS = 10_000;

/** The most live sessions one plan may let a user run at once. */
export const LIVE_PLAN_CONCURRENT_SESSIONS_MAX = 100;

/** A Twitch client id is letters and digits; it is sent as a request header, so nothing else passes. */
export const LIVE_TWITCH_CLIENT_ID_PATTERN = /^[\dA-Za-z]{0,64}$/u;

/** `pg_advisory_xact_lock` key text of the one policy writer. */
export const LIVE_POLICY_LOCK_KEY = 'live:policy';

/** A model chain is walked in order: the first model, then its fallbacks (1..5 in all). */
export const LIVE_MODEL_CHAIN_MIN = 1;
export const LIVE_MODEL_CHAIN_MAX = 5;

/** Extra "council" agents (owner decision 2026-11-26): each drafts, the main model merges. */
export const LIVE_COUNCIL_MIN = 1;
export const LIVE_COUNCIL_MAX = 3;

/** The one council agent a version saved before 2026-11-26 gets (mirrors the seeder). */
export const LIVE_COUNCIL_DEFAULT_AGENT = {
  connector: 'GEMINI',
  model: 'gemini-3.1-flash-lite',
  style: 'OPENAI_COMPAT',
} as const;

/** The context card's budgets when a policy version does not set them. */
export const CONTEXT_BRIEF_DEFAULTS = {
  enabled: true,
  maxKeywords: 300,
  maxQueries: 12,
  researchDepth: 3,
  refreshSeconds: 900,
  minTranscriptChars: 600,
} as const;
