import type { RefusalDetails } from '../types/error-response-body.type';

function isBound(value: unknown): value is number | string | null {
  return value === null || typeof value === 'number' || typeof value === 'string';
}

/**
 * The only `details` fields a `BusinessException` may put on the wire here: how much of a limit is used and over
 * which window, and the bounds and current version of a refused setting write. Anything else on `details` is dropped, so an exception can
 * never leak an internal figure through this path.
 */
export function pickRefusalDetails(details: unknown): RefusalDetails | undefined {
  if (typeof details !== 'object' || details === null) {
    return undefined;
  }
  const { used, limit, window, min, max, currentVersion } = details as Record<string, unknown>;
  const picked: RefusalDetails = {
    ...(typeof used === 'number' ? { used } : {}),
    ...(typeof limit === 'number' ? { limit } : {}),
    ...(typeof window === 'string' ? { window } : {}),
    ...(isBound(min) ? { min } : {}),
    ...(isBound(max) ? { max } : {}),
    ...(typeof currentVersion === 'number' ? { currentVersion } : {}),
  };
  return Object.keys(picked).length === 0 ? undefined : picked;
}
