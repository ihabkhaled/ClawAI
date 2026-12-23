import { type PlanFeatureKey } from '../../../generated/prisma';
import { type PLAN_FILE_ALLOWANCE_DEFAULT } from '../constants/plan-file-allowance.constants';
import { type FeatureRuleValues } from './feature-rule-values.types';

/** Per-day file caps as the plan API speaks them: null = unlimited, 0 = off, absent = leave as is. */
export type PlanFileAllowanceFields = {
  maxFileGenerationsPerDay?: number | null;
  maxFileTransformsPerDay?: number | null;
};

/** What a plan write may carry. DEFAULT removes the plan's own number. */
export type PlanFileAllowanceChange = {
  [Field in keyof PlanFileAllowanceFields]:
    PlanFileAllowanceFields[Field] | typeof PLAN_FILE_ALLOWANCE_DEFAULT;
};

/** One rule to write; `rule: null` removes it. */
export type PlanFileRuleWrite = { feature: PlanFeatureKey; rule: FeatureRuleValues | null };
