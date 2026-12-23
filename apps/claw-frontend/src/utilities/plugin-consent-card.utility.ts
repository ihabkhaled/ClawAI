import {
  PLUGIN_CONSENT_ERROR_FALLBACK_KEY,
  PLUGIN_CONSENT_ERROR_KEYS,
} from '@/constants/plugin-consent-card.constants';
import { PluginConsentStatus } from '@/enums/plugin-consent-card.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { PluginConsentRequestView } from '@/types/plugin-consent-card.types';

/** Whole seconds until the request lapses, never negative. */
export function secondsLeft(expiresAt: string, now: number): number {
  const deadline = Date.parse(expiresAt);
  return Number.isNaN(deadline) ? 0 : Math.max(Math.ceil((deadline - now) / 1000), 0);
}

/** A request the user can still answer: pending and not past its deadline. */
export function isOpenRequest(request: PluginConsentRequestView, now: number): boolean {
  return request.status === PluginConsentStatus.Pending && secondsLeft(request.expiresAt, now) > 0;
}

/** The sentence for a failed answer: a refused choice is named, anything else reads as "could not be saved". */
export function consentErrorKey(error: unknown): string {
  if (error instanceof ApiClientError && error.code !== undefined) {
    const key = Object.hasOwn(PLUGIN_CONSENT_ERROR_KEYS, error.code)
      ? PLUGIN_CONSENT_ERROR_KEYS[error.code]
      : undefined;
    if (key !== undefined) {
      return key;
    }
  }
  return PLUGIN_CONSENT_ERROR_FALLBACK_KEY;
}
