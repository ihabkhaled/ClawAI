import { FEATURE_REFUSAL_CODES } from '../constants/feature-refusal.constants';
import { type FeatureRefusalFields } from '../types/feature-refusal-fields.type';

function asText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

/**
 * The fields of a feature or allowance refusal, copied one by one (never spread): an error body is
 * readable by the caller. Undefined for any other code.
 */
export function pickFeatureRefusalFields(
  code: string | undefined,
  response: Record<string, unknown>,
): FeatureRefusalFields | undefined {
  if (code === undefined || !FEATURE_REFUSAL_CODES.has(code)) {
    return undefined;
  }
  return {
    feature: asText(response['feature']),
    reason: asText(response['reason']),
    featureState: asText(response['featureState']),
    used: asCount(response['used']),
    limit: asCount(response['limit']),
    window: response['window'] === null ? null : asText(response['window']),
  };
}
