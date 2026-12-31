import { type PlanFeature } from '@claw/shared-entitlements';
import { type ModelCostClass, type Permission } from '@claw/shared-types';

export type SendMessageAccessOptions = {
  provider?: string;
  model?: string;
  // The prompt's token cost, counted before the provider is called. Charged
  // against the daily allowance up front so a user who cannot afford to ask is
  // refused here rather than after the reply has already been paid for.
  promptTokens?: number;
  // Plan-feature gate(s) the caller wants enforced alongside the model/quota
  // checks. When set, the user's resolved plan must unlock EVERY listed gate
  // (or the user must be ADMIN) — otherwise a 403 BusinessException with code
  // PLAN_FEATURE_DISABLED is thrown on the first locked feature. ADMIN
  // bypasses via hasPlanFeature. Accepts either a single feature or an array
  // so a compare-mode call that also enables judge + research can assert all
  // three in one pass.
  requireFeature?: PlanFeature | readonly PlanFeature[];
  // RBAC permission gate. Asserted alongside (not instead of) the model + quota
  // checks via the same entitlements payload. Missing the permission throws a
  // structured 403 INSUFFICIENT_PERMISSIONS contract (matching shared-
  // entitlements' PermissionGuard). ADMIN bypasses via hasPermission.
  requirePermission?: Permission;
};

/** One Highlight Studio pick about to be called through internal generate. */
export type HighlightPickAccessOptions = {
  provider: string;
  model: string;
  promptTokens: number;
  hasImages: boolean;
};

// One model's answer for the picker: may this user choose it as the primary?
export type ModelAccessEntry = {
  provider: string;
  model: string;
  allowed: boolean;
  // True when the plan's credit cannot pay for it (ADR-350): the pickers leave it out.
  hidden?: boolean;
  // The cost BAND only (rule 37: never a rate). Absent when routing could not answer, so an old
  // or degraded picker simply shows no mark.
  costClass?: ModelCostClass;
  // True when using this model spends no PAYG credit for this user (an administrator, a FREE
  // model, or a model inside the plan's included set). False when it is not allowed or would
  // draw on credit. Optional so old clients keep working.
  coveredByAllowance?: boolean;
};
