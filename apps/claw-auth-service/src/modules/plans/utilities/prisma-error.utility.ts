import { findDatabaseError, isUniqueViolation } from '@claw/shared-utilities';

/**
 * True for a unique violation on the user column of the trial transaction.
 *
 * `plan_trial_redemptions.user_id` is the only unique constraint that transaction can violate, so an
 * error that names no constraint still means "already redeemed", never a 500.
 */
export function isUniqueViolationOnUser(error: unknown): boolean {
  if (!isUniqueViolation(error)) return false;
  const constraint = findDatabaseError(error)?.constraint;
  return constraint === undefined || constraint.includes('user_id');
}
