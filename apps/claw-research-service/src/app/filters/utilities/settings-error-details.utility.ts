import type { SettingsErrorDetails } from '../types/error-response-body.type';

function isBound(value: unknown): value is number | string | null {
  return value === null || typeof value === 'number' || typeof value === 'string';
}

/**
 * The only `details` fields a `BusinessException` may put on the wire here: the bounds and the current version of
 * a refused setting write. Anything else on `details` is dropped, so an exception can never leak an internal
 * figure through this path.
 */
export function pickSettingsErrorDetails(details: unknown): SettingsErrorDetails | undefined {
  if (typeof details !== 'object' || details === null) {
    return undefined;
  }
  const source = details as Record<string, unknown>;
  const picked: SettingsErrorDetails = {};
  if (isBound(source['min'])) {
    picked.min = source['min'];
  }
  if (isBound(source['max'])) {
    picked.max = source['max'];
  }
  if (typeof source['currentVersion'] === 'number') {
    picked.currentVersion = source['currentVersion'];
  }
  return Object.keys(picked).length === 0 ? undefined : picked;
}
