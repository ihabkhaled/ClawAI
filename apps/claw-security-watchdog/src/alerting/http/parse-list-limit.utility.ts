import { HttpError } from './http-error';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/** Parses the `limit` query parameter for `GET /api/admin/watchdog/alerts`: defaults to 50,
 *  refuses anything non-numeric, non-integer, below 1 or above 100. */
export function parseListLimit(rawLimit: string | null): number {
  if (rawLimit === null || rawLimit === '') {
    return DEFAULT_LIMIT;
  }
  const parsed = Number(rawLimit);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw new HttpError(
      400,
      'INVALID_LIMIT',
      `limit must be an integer between 1 and ${MAX_LIMIT}`,
    );
  }
  return parsed;
}
