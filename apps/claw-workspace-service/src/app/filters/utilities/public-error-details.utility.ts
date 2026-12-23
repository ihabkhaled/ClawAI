import type { PublicErrorDetails } from '../types/error-response-body.type';

function isBound(value: unknown): value is number | string | null {
  return value === null || typeof value === 'number' || typeof value === 'string';
}

/**
 * The allow-listed `details` of a `BusinessException`. Everything else (model names, raw input, a
 * status) stays inside: `details` was never sent before, so nothing may start leaking through it.
 */
export function pickPublicErrorDetails(details: unknown): PublicErrorDetails {
  if (typeof details !== 'object' || details === null) return {};
  const source = details as Record<string, unknown>;
  const picked: PublicErrorDetails = {};
  if (isBound(source['min'])) picked.min = source['min'];
  if (isBound(source['max'])) picked.max = source['max'];
  if (typeof source['currentVersion'] === 'number') {
    picked.currentVersion = source['currentVersion'];
  }
  if (typeof source['limit'] === 'number') picked.limit = source['limit'];
  if (typeof source['windowSeconds'] === 'number') picked.windowSeconds = source['windowSeconds'];
  return picked;
}
