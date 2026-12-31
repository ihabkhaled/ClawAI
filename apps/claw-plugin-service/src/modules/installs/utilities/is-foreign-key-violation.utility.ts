import { isForeignKeyViolation as isDatabaseForeignKeyViolation } from '@claw/shared-utilities';

/** True when the database refused a write for a foreign key, without importing the client. */
export function isForeignKeyViolation(error: unknown): boolean {
  return isDatabaseForeignKeyViolation(error);
}
