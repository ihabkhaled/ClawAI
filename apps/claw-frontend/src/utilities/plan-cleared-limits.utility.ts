import { PLAN_CLEARABLE_FIELDS } from '@/constants/plan.constants';
import type { PlanFormState, PlanView, UpdatePlanRequest } from '@/types/plan.types';

/**
 * The limits (and description) an admin emptied on a plan that has them. Leaving such a field out keeps the old
 * value, so the request says null: unlimited again.
 */
export function clearedPlanLimits(
  initial: PlanView | null,
  state: PlanFormState,
): Pick<UpdatePlanRequest, (typeof PLAN_CLEARABLE_FIELDS)[number]> {
  return Object.fromEntries(
    PLAN_CLEARABLE_FIELDS.filter(
      (field) =>
        initial !== null &&
        initial[field] !== null &&
        initial[field] !== undefined &&
        state[field].trim() === '',
    ).map((field) => [field, null]),
  );
}
