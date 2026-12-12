import { useContext } from 'react';

import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { LocaleContext } from '@/lib/i18n/locale-context';

/**
 * The language numbers, units and dates are written in. A component that only formats a figure
 * (and gets its words as props) reads it here, so it still renders where no provider is mounted
 * (a story, a unit test of the leaf); the app itself always has one.
 */
export function useDisplayLocale(): string {
  return useContext(LocaleContext)?.locale ?? DEFAULT_LOCALE;
}
