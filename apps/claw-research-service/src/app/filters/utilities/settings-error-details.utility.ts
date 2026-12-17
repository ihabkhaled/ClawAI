import type { DeepRefusalDetails, SettingsErrorDetails } from '../types/error-response-body.type';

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

/** Exactly four figures of a Deep research consent or refusal; `limit` may be null (no cap). Nothing else passes. */
export function pickDeepRefusalDetails(details: unknown): DeepRefusalDetails | undefined {
  if (typeof details !== 'object' || details === null) {
    return undefined;
  }
  const source = details as Record<string, unknown>;
  const picked: DeepRefusalDetails = {};
  const { priceMicroUsd, used, limit, creditAvailableMicroUsd } = source;
  if (typeof priceMicroUsd === 'number') {
    picked.priceMicroUsd = priceMicroUsd;
  }
  if (typeof used === 'number') {
    picked.used = used;
  }
  if (limit === null || typeof limit === 'number') {
    picked.limit = limit;
  }
  if (typeof creditAvailableMicroUsd === 'number') {
    picked.creditAvailableMicroUsd = creditAvailableMicroUsd;
  }
  return Object.keys(picked).length === 0 ? undefined : picked;
}
