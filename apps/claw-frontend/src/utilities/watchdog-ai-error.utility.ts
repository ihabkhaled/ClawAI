import { WATCHDOG_AI_ERROR_LABEL_KEYS } from '@/constants/watchdog-response.constants';
import { ApiClientError } from '@/services/shared/api-client';

/** The translation key of a refusal the watchdog explains by code, or null for anything else. */
export function watchdogAiErrorKey(error: Error): string | null {
  const code = error instanceof ApiClientError ? error.code : undefined;
  return code === undefined ? null : (WATCHDOG_AI_ERROR_LABEL_KEYS[code] ?? null);
}
