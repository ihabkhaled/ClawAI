import type { ExecutionOptions } from '../types/execution-options.types';
import type { ProviderRetryPlan } from '../types/provider-retry.types';

import { providerRetryPlan } from './provider-http-failure.utility';
import { isEffortRejection } from './turn-effort.utility';

/**
 * What one retry would change after this failure. A refused effort level is lowered, and only when this call actually
 * carried one: another refusal that merely mentions reasoning is not resent unchanged.
 */
export function retryPlanFor(
  error: unknown,
  options: ExecutionOptions | undefined,
  sentValue: string | undefined,
): ProviderRetryPlan | undefined {
  return (
    providerRetryPlan(error) ??
    (sentValue !== undefined && options?.effortOff !== true && isEffortRejection(error, sentValue)
      ? { reason: 'refused the effort setting', dropEffort: true, effortBelow: sentValue }
      : undefined)
  );
}

/** The retry's options without what the provider refused: its own server tools, or that effort level. */
export function withoutRefused(
  options: ExecutionOptions | undefined,
  plan: ProviderRetryPlan,
): ExecutionOptions | undefined {
  const vendorless =
    plan.dropVendorTools === true && options !== undefined
      ? { ...options, vendorToolsOff: true }
      : options;
  return plan.dropEffort === true
    ? {
        fastPathEnabled: false,
        applyShortResponseConstraint: false,
        ...vendorless,
        ...(plan.effortBelow === undefined
          ? { effortOff: true }
          : { effortBelow: plan.effortBelow }),
      }
    : vendorless;
}
