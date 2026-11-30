import { HTTP_STATUS_CONFLICT } from '@/constants/http-status.constants';

/** A policy save refused because a newer version was saved first. */
export function isPolicyConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    error.status === HTTP_STATUS_CONFLICT
  );
}
