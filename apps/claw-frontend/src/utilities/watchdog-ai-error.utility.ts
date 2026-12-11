import { WATCHDOG_AI_SAVE_ERROR_LABEL_KEYS } from '@/constants/watchdog-response.constants';
import { ApiClientError } from '@/services/shared/api-client';

/**
 * The sentence for a refused save the watchdog explains by code, or null: any other refusal is just
 * "could not save", never the server's code or English text.
 */
export function watchdogAiSaveErrorKey(error: Error): string | null {
  const code = error instanceof ApiClientError ? error.code : undefined;
  return code === undefined ? null : (WATCHDOG_AI_SAVE_ERROR_LABEL_KEYS.get(code) ?? null);
}
