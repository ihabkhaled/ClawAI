import { PlanFeatureAccessMode, PlanFeatureWindow } from '../../../generated/prisma';
import { type FeatureRuleValues } from '../types/feature-rule-values.types';

/** A per-UTC-day count as a feature rule: null is unlimited, 0 is disabled, anything else is the cap. */
export function toDailyCountRule(perDay: number | null): FeatureRuleValues {
  if (perDay === null) {
    return {
      accessMode: PlanFeatureAccessMode.ENABLED,
      limit: null,
      window: PlanFeatureWindow.DAY,
    };
  }
  if (perDay === 0) {
    return {
      accessMode: PlanFeatureAccessMode.DISABLED,
      limit: null,
      window: PlanFeatureWindow.DAY,
    };
  }
  return {
    accessMode: PlanFeatureAccessMode.LIMITED,
    limit: perDay,
    window: PlanFeatureWindow.DAY,
  };
}
