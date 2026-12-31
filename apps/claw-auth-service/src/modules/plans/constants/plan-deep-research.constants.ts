/** The Deep research allowance a plan may carry, and the switch that makes it public. */

// invariant(db-column): the most Deep research jobs an administrator can type for a plan's monthly
// count (null is how a plan says no cap). A bound on the form field, never a plan's own number.
export const PLAN_DEEP_RESEARCH_JOBS_MAX = 100_000;

// invariant(db-column): the bounds of a plan's per-job Deep research money cap, micro-USD; the same numbers as
// the CHECK in migration 20261218100000. A bound on the form field, never a plan's own number.
export const PLAN_DEEP_RESEARCH_COST_MIN = 100_000;
// invariant(db-column): the upper bound of the same CHECK (migration 20261218100000), $50.
export const PLAN_DEEP_RESEARCH_COST_MAX = 50_000_000;

/**
 * System setting (SystemSettingService, absent = false) that says Deep research has launched for
 * users. While it is off the plan catalogue the payment service and the pricing pages read leaves the
 * two Deep research fields out, so no plan card or pricing line mentions the feature. The admin plan
 * form and the plan's own stored values are never affected.
 */
export const DEEP_RESEARCH_PUBLIC_SETTING_KEY = 'deep_research.public';

// invariant(db-column): the bounds of the CHECK on `plans.deep_research_retention_days`.
export const PLAN_DEEP_RESEARCH_RETENTION_MIN = 0;
// invariant(db-column): the upper bound of the same CHECK.
export const PLAN_DEEP_RESEARCH_RETENTION_MAX = 3650;
