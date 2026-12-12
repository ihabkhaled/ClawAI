import type { RegistrySettingLocaleTexts } from '@/types/registry-settings-i18n.types';

/** One label in every locale, written as a row: `en` first, then the others in alphabetical order of locale code. */
export function registryLabel(
  en: string,
  ar: string,
  de: string,
  es: string,
  fa: string,
  fr: string,
  hi: string,
  it: string,
  ja: string,
  pt: string,
  ru: string,
  th: string,
  zh: string,
): RegistrySettingLocaleTexts {
  return { en, ar, de, es, fa, fr, hi, it, ja, pt, ru, th, zh };
}
