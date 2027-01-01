import { findDatabaseError, isUniqueViolation } from '@claw/shared-utilities';

/**
 * True for a unique-constraint refusal on the given column.
 *
 * PostgreSQL names the index it refused on (`users_email_key`). A refusal whose index cannot be read
 * is NOT claimed: an unidentified constraint must not be reported to a user as "that address is taken".
 */
export function isUniqueViolationOn(error: unknown, column: string): boolean {
  return (
    isUniqueViolation(error) && findDatabaseError(error)?.constraint?.includes(column) === true
  );
}
