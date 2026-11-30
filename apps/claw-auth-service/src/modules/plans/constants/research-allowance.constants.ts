import {
  PlanFeatureAccessMode,
  PlanFeatureKey,
  PlanFeatureWindow,
} from '../../../generated/prisma';
import { type FeatureRuleValues } from '../types/feature-rule-values.types';

/** The features research-service reserves before it searches, reads a page or extracts from it. */
export const RESEARCH_ALLOWANCE_FEATURES: readonly PlanFeatureKey[] = [
  PlanFeatureKey.WEB_SEARCH,
  PlanFeatureKey.WEB_FETCH,
  PlanFeatureKey.WEB_EXTRACT,
];

/**
 * What a plan with no rule for one of them means: counted, never capped. It is
 * also what a new plan is given. Every other feature fails closed without a rule;
 * these were never refused before they were enforced, so only a rule somebody
 * configured (LIMITED or DISABLED) may refuse them.
 */
export const OPEN_RESEARCH_ALLOWANCE_RULE: FeatureRuleValues = {
  accessMode: PlanFeatureAccessMode.ENABLED,
  limit: null,
  window: PlanFeatureWindow.MONTH,
};
