import type { ExecutionOptions } from '../types/execution-options.types';
import type { ProviderRetryPlan } from '../types/provider-retry.types';

import { providerRetryPlan } from './provider-http-failure.utility';
import { isEffortRejection } from './turn-effort.utility';

/**
 * What one retry would change after this failure. A refused effort field is dropped once, and only when this call
 * actually carried one: another refusal that merely mentions reasoning is not resent unchanged.
 */
export function retryPlanFor(
  error: unknown,
  options: ExecutionOptions | undefined,
  effortSent: boolean,
): ProviderRetryPlan | undefined {
  return (
    providerRetryPlan(error) ??
    (effortSent && options?.effortOff !== true && isEffortRejection(error)
      ? { reason: 'refused the effort setting', dropEffort: true }
      : undefined)
  );
}

/** The retry's options without what the provider refused: its own server tools, or the effort field. */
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
        effortOff: true,
      }
    : vendorless;
}
