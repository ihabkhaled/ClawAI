import { UNIQUE_VIOLATION_CODE } from '../../plugin-import/constants/plugin-import.constants';

/** True for the database's "that row already exists" error, which two racing saves can raise. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === UNIQUE_VIOLATION_CODE
  );
}
