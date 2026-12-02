/** How long the public plan list is kept in memory, per replica (ADR-256). */
export const HIGHLIGHT_PLAN_LIMITS_CACHE_MS = 30_000;

/** Per visitor address. The list is small and cached; a page render reads it once a minute. */
export const HIGHLIGHT_PLAN_LIMITS_THROTTLE = { default: { limit: 120, ttl: 60_000 } };

/** Listed first, in this order; every other enabled plan follows by name. */
export const HIGHLIGHT_PLAN_LIMITS_ORDER: readonly string[] = [
  'free',
  'starter',
  'plus',
  'pro',
  'team',
  'scale',
];

/** Rows that are never public: the staff plan and the plan without limits. */
export const HIGHLIGHT_PLAN_LIMITS_HIDDEN: ReadonlySet<string> = new Set(['admin', 'unlimited']);
