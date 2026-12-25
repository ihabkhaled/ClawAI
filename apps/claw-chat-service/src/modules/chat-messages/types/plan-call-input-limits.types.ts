import type { UserEntitlements } from '@claw/shared-entitlements';

/**
 * The plan limits as auth-service may send them. `maxInputTokensPerCall` is the
 * most input tokens one platform-paid call may carry (ADR-197); an auth-service
 * that does not send it leaves only its own refusal.
 */
export type PlanCallInputLimits = NonNullable<UserEntitlements['plan']>['limits'] & {
  readonly maxInputTokensPerCall?: number | null;
};
