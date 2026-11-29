import { HIGHLIGHT_UNIQUE_VIOLATION } from '../constants/highlight-billing.constants';

export function isHighlightUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === HIGHLIGHT_UNIQUE_VIOLATION
  );
}
