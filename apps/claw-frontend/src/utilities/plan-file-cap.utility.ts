import {
  PLAN_FILE_CAP_DEFAULT,
  PLAN_FILE_CAP_FIELDS,
  PLAN_FILE_CAP_UNLIMITED,
} from '@/constants/plan.constants';
import type { PlanFormState, PlanView, UpdatePlanRequest } from '@/types/plan.types';

/** Absent = the platform default (blank); null = no cap; a number, 0 included, is that number. */
export function fileCapToInput(cap: number | null | undefined): string {
  if (cap === undefined) {
    return '';
  }
  return cap === null ? PLAN_FILE_CAP_UNLIMITED : String(cap);
}

/**
 * The caps an admin emptied on a plan that has them. Leaving such a field out would keep the old number, so the
 * request names the platform default instead.
 */
export function resetFileCaps(
  initial: PlanView | null,
  state: PlanFormState,
): Pick<UpdatePlanRequest, 'maxFileGenerationsPerDay' | 'maxFileTransformsPerDay'> {
  return Object.fromEntries(
    PLAN_FILE_CAP_FIELDS.filter(
      (field) => initial?.[field] !== undefined && state[field].trim() === '',
    ).map((field) => [field, PLAN_FILE_CAP_DEFAULT]),
  );
}
