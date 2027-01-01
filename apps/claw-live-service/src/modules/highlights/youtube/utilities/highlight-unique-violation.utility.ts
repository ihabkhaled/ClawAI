import { isUniqueViolation } from '@claw/shared-utilities';

/** False for the database's unique-key refusal; every other failure is passed on. */
export function highlightFalseOnDuplicate(error: unknown): false {
  if (isUniqueViolation(error)) return false;
  throw error;
}
