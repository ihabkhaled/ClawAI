import { AffordabilityOverrideMode } from '@/enums';

/** The classes an administrator can force for a whole plan. */
export const AFFORDABILITY_CLASSES = ['CHEAP', 'STANDARD', 'PREMIUM', 'ULTRA'] as const;

export const AFFORDABILITY_MODE_LABEL_KEYS: Record<AffordabilityOverrideMode, string> = {
  [AffordabilityOverrideMode.AUTOMATIC]: 'planAffordability.automatic',
  [AffordabilityOverrideMode.SHOW]: 'planAffordability.show',
  [AffordabilityOverrideMode.HIDE]: 'planAffordability.hide',
};
