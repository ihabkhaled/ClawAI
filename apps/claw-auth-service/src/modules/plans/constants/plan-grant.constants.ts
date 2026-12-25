/** Refusal code for a missing/invalid admin-grant duration. */
export const PLAN_GRANT_DURATION_INVALID = 'PLAN_GRANT_DURATION_INVALID';
/** Refusal code for a missing/empty admin-grant reason. */
export const PLAN_GRANT_REASON_REQUIRED = 'PLAN_GRANT_REASON_REQUIRED';
/** Ceiling on an admin grant's duration — a deliberate cap against a typo like
 * 240 silently granting two decades, not a real expected value. */
export const PLAN_GRANT_MAX_DURATION_MONTHS = 60;
/** Ceiling on an admin grant given in days. Ten years, matching the trial-length ceiling. */
export const PLAN_GRANT_MAX_DURATION_DAYS = 3650;

export const PLAN_CREDIT_RATE_CHANGED_ACTION = 'plan_credit_rate_changed';
export const PLAN_COST_LIMIT_SHARE_CHANGED_ACTION = 'plan_cost_limit_share_changed';
// invariant(db-column): mirrors the default of plans.payg_credit_percent_bps.
export const DEFAULT_PLAN_CREDIT_PERCENT_BPS = 3000;
