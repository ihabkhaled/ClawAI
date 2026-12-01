import { PLATFORM_MODEL_ERROR_MESSAGE_KEYS } from '@/constants/platform-model.constants';
import type { TranslateFunction } from '@/types/i18n.types';
import { showToast } from '@/utilities/toast.utility';

/** The translated sentence of a refused model chain; null for any other error. */
export function platformModelErrorKey(error: unknown): string | null {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  return PLATFORM_MODEL_ERROR_MESSAGE_KEYS.get(code) ?? null;
}

/** A refused policy save: a model chain refusal in the reader's language, else the usual toast. */
export function showPolicySaveError(
  error: unknown,
  t: TranslateFunction,
  fallbackKey: string,
): void {
  const key = platformModelErrorKey(error);
  if (key === null) {
    showToast.apiError(error, t(fallbackKey));
    return;
  }
  showToast.error({ title: t('common.error'), description: t(key) });
}
