import { AffordabilityOverrideMode } from '@/enums';

/** The classes an administrator can force for a whole plan. */
export const AFFORDABILITY_CLASSES = ['CHEAP', 'STANDARD', 'PREMIUM', 'ULTRA'] as const;

export const AFFORDABILITY_MODE_LABEL_KEYS: Record<AffordabilityOverrideMode, string> = {
  [AffordabilityOverrideMode.AUTOMATIC]: 'planAffordability.automatic',
  [AffordabilityOverrideMode.SHOW]: 'planAffordability.show',
  [AffordabilityOverrideMode.HIDE]: 'planAffordability.hide',
};

// invariant(wire): mirrors the preview DTO bounds in auth-service (plan-affordability.dto.ts).
export const AFFORDABILITY_TOKENS_MAX = 1_000_000_000;
// invariant(wire): mirrors the preview DTO bounds in auth-service.
export const AFFORDABILITY_PERIOD_DAYS_MAX = 366;
export const AFFORDABILITY_DRAFT_ERROR_KEYS = {
  tokens: 'planAffordability.invalidTokens',
  inputShare: 'planAffordability.invalidInputShare',
  periodDays: 'planAffordability.invalidPeriod',
} as const;
