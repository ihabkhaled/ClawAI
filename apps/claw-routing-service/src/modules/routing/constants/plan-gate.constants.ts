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
 * A picture route names a real model, so the plan's model rules apply to it (`IMAGE_GEMINI` is priced as
 * `GEMINI`). The plan feature is still checked in image-service (`allowImageGeneration`).
 */
export const PICTURE_ROUTE_PROVIDER_PREFIX = 'IMAGE_';

/**
 * A video route is a capability, gated by plan feature in image-service: routing never picks its model.
 * A file route is the same: chat-service picks who writes the file and checks that model against the plan.
 */
export const VIDEO_ROUTE_PROVIDER_PREFIX = 'VIDEO_';
