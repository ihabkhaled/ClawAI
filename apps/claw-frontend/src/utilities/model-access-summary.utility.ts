import { ALL_MODELS_HIDDEN_KEY } from '@claw/shared-constants';

import { PlanModelAccessMode } from '@/enums/plan-model-access-mode.enum';
import type { ModelAccessSummary, ModelAccessSummaryInput } from '@/types/plan.types';

/**
 * What My plan says about the plan's models. "All models" is claimed only for a plan that really opens
 * every model; an empty list alone does not mean that.
 */
export function summarizeModelAccess({
  accessMode,
  costClasses,
  hiddenModels,
  hasListedModels,
}: ModelAccessSummaryInput): ModelAccessSummary {
  const nothing: ModelAccessSummary = {
    messageKey: 'marketing.pricing.modelAccessNone',
    costClasses: [],
  };
  if (hiddenModels.includes(ALL_MODELS_HIDDEN_KEY)) {
    return nothing;
  }
  switch (accessMode) {
    case PlanModelAccessMode.DENY_ALL:
      return nothing;
    case PlanModelAccessMode.ALLOW_LIST:
      return hasListedModels ? { messageKey: null, costClasses: [] } : nothing;
    case PlanModelAccessMode.ALLOW_COST_CLASSES:
      return costClasses.length === 0
        ? nothing
        : { messageKey: 'userPlan.modelClassesIncluded', costClasses: [...costClasses] };
    default:
      if (hasListedModels) {
        return { messageKey: null, costClasses: [] };
      }
      return {
        messageKey:
          hiddenModels.length > 0 ? 'userPlan.someModelsNotIncluded' : 'userPlan.allModelsAllowed',
        costClasses: [],
      };
  }
}
