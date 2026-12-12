import { useCallback, useContext } from 'react';

import { LocaleContext } from '@/lib/i18n/locale-context';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import type { TranslateFunction } from '@/types/i18n.types';

/**
 * `t` for a small leaf (a copy button, a risk badge) that its parents render with their own `t`
 * prop in tests and stories: without a provider it answers the key itself instead of throwing.
 * The app always has a provider, so a reader never sees a key from here.
 */
export function useOptionalTranslation(): TranslateFunction {
  const context = useContext(LocaleContext);
  const dictionary = context?.dictionary;
  return useCallback(
    (key: string, params?: Record<string, string | number>): string =>
      dictionary === undefined ? key : resolveTranslation(dictionary, key, params),
    [dictionary],
  );
}
