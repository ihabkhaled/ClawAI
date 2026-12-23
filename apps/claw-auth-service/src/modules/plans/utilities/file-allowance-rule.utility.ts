import {
  PlanFeatureAccessMode,
  PlanFeatureKey,
  type PlanFeatureRule,
} from '../../../generated/prisma';
import { PLAN_FILE_ALLOWANCE_DEFAULT } from '../constants/plan-file-allowance.constants';
import {
  type PlanFileAllowanceChange,
  type PlanFileAllowanceFields,
  type PlanFileRuleWrite,
} from '../types/plan-file-allowance.types';
import { toDailyCountRule } from './daily-count-rule.utility';

/** Splits the two file caps off a plan write: they are feature rules, not plan columns. */
export function splitFileAllowance<T extends PlanFileAllowanceChange>(
  input: T,
): {
  data: Omit<T, keyof PlanFileAllowanceFields>;
  rules: PlanFileRuleWrite[];
} {
  const { maxFileGenerationsPerDay, maxFileTransformsPerDay, ...data } = input;
  const caps = [
    { feature: PlanFeatureKey.FILE_GENERATION, perDay: maxFileGenerationsPerDay },
    { feature: PlanFeatureKey.FILE_TRANSFORM, perDay: maxFileTransformsPerDay },
  ];
  const rules = caps.flatMap(({ feature, perDay }) =>
    perDay === undefined
      ? []
      : [
          {
            feature,
            rule: perDay === PLAN_FILE_ALLOWANCE_DEFAULT ? null : toDailyCountRule(perDay),
          },
        ],
  );
  return { data, rules };
}

function toPerDay(rule: PlanFeatureRule | undefined): number | null | undefined {
  if (rule === undefined) return undefined;
  if (rule.accessMode === PlanFeatureAccessMode.ENABLED) return null;
  return rule.accessMode === PlanFeatureAccessMode.DISABLED ? 0 : (rule.limit ?? 0);
}

/** The plan-view fields. A field is absent when the plan has no rule and the registry default applies. */
export function toFileAllowanceFields(
  rules: readonly PlanFeatureRule[] | undefined,
): PlanFileAllowanceFields {
  const perDay = (feature: PlanFeatureKey): number | null | undefined =>
    toPerDay(rules?.find((rule) => rule.feature === feature));
  const generations = perDay(PlanFeatureKey.FILE_GENERATION);
  const transforms = perDay(PlanFeatureKey.FILE_TRANSFORM);
  return {
    ...(generations === undefined ? {} : { maxFileGenerationsPerDay: generations }),
    ...(transforms === undefined ? {} : { maxFileTransformsPerDay: transforms }),
  };
}
