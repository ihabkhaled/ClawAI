import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';

/** The language a test renders in. Set it before the render; the real dictionary of that language answers. */
export const lang: { locale: Locale } = { locale: Locale.EN };

export function translate(key: string, params?: Record<string, string | number>): string {
  return resolveTranslation(getDictionary(lang.locale), key, params);
}

/** The `@/lib/i18n` stand-in: the real words of the chosen language, and its real direction. */
export function realI18nMock(): Record<string, unknown> {
  return {
    useTranslation: () => ({
      t: translate,
      locale: lang.locale,
      dir: lang.locale === Locale.AR ? 'rtl' : 'ltr',
    }),
  };
}

export const LANGUAGES: Array<[string, Locale]> = [
  ['English', Locale.EN],
  ['Arabic', Locale.AR],
];
