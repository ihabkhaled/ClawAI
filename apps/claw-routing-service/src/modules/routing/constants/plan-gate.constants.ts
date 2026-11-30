/**
 * `PlanModelAccessMode` values that restrict nothing. auth-service reads
 * `LEGACY_UNRESTRICTED` the same as `ALLOW_ALL`, and `allowedModelKeys` sends an
 * empty list for both, so routing must read both as unrestricted too.
 */
export const UNRESTRICTED_PLAN_ACCESS_MODES: ReadonlySet<string> = new Set([
  'ALLOW_ALL',
  'LEGACY_UNRESTRICTED',
]);

/** Reason tag of a decision refused because no model is on the plan. */
export const PLAN_REFUSAL_REASON_TAG = 'plan_no_allowed_model';

/** Reason tag of an off-plan pick that was replaced by an eligible model on the plan. */
export const PLAN_SUBSTITUTE_REASON_TAG = 'plan_substitute';

/** How many more eligible models a plan substitute keeps as its fallback chain. */
export const PLAN_SUBSTITUTE_FALLBACK_LIMIT = 3;

/**
 * Image and video routes are capabilities, not models on a plan list: no price
 * row exists under these provider names. The plan gates them by feature in the
 * service that does the work (image-service `allowImageGeneration`). File
 * generation is the same, under `FILE_GENERATION_PROVIDER`.
 */
export const CAPABILITY_ROUTE_PROVIDER_PREFIXES: readonly string[] = ['IMAGE_', 'VIDEO_'];
