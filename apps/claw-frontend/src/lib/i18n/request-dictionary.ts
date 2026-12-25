import 'server-only';

import { headers } from 'next/headers';

import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import type { Locale } from '@/enums/locale.enum';
import type { DictionarySplit } from '@/types/dictionary-split.types';
import { isSupportedLocale } from '@/utilities/locale.utility';

import { loadDictionary } from './dictionary-loader';
import { splitDictionary } from './dictionary-subset.utility';
import { DEFAULT_LOCALE } from './i18n.constants';
import { PUBLIC_DICTIONARY_PATHS } from './public-dictionary-paths.constants';

const PUBLIC_PATHS: ReadonlySet<string> = new Set(PUBLIC_DICTIONARY_PATHS);

/** The locale of this request, with its dictionary cut into the public part and the rest. */
export async function loadRequestDictionary(): Promise<DictionarySplit & { locale: Locale }> {
  const requested = (await headers()).get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requested) ? requested : DEFAULT_LOCALE;
  return { locale, ...splitDictionary(await loadDictionary(locale), PUBLIC_PATHS) };
}
