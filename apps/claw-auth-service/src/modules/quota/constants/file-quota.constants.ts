import { PlanFeatureKey } from '../../../generated/prisma';

/** The allowances of file work: a count per day, no tokens. */
export const FILE_ALLOWANCE_FEATURES: readonly PlanFeatureKey[] = [
  PlanFeatureKey.FILE_GENERATION,
  PlanFeatureKey.FILE_TRANSFORM,
];

// invariant(unit): milliseconds in a second
export const FILE_HOLD_MS_PER_SECOND = 1000;

// invariant(unit): milliseconds in an hour, the span `auth.fileFailuresPerHour` is named after
export const FILE_FAILURE_WINDOW_MS = 3_600_000;

/** The `window` a refusal for failed files names, where a used-up daily count names DAY. */
export const FILE_FAILURE_WINDOW = 'HOUR';
