import { Locale } from '@/enums/locale.enum';
import { highlightsAr } from '@/lib/i18n/locales/highlights/ar';
import { highlightsDe } from '@/lib/i18n/locales/highlights/de';
import { highlightsEn } from '@/lib/i18n/locales/highlights/en';
import { highlightsEs } from '@/lib/i18n/locales/highlights/es';
import { highlightsFa } from '@/lib/i18n/locales/highlights/fa';
import { highlightsFr } from '@/lib/i18n/locales/highlights/fr';
import { highlightsHi } from '@/lib/i18n/locales/highlights/hi';
import { highlightsIt } from '@/lib/i18n/locales/highlights/it';
import { highlightsJa } from '@/lib/i18n/locales/highlights/ja';
import { highlightsPt } from '@/lib/i18n/locales/highlights/pt';
import { highlightsRu } from '@/lib/i18n/locales/highlights/ru';
import { highlightsTh } from '@/lib/i18n/locales/highlights/th';
import { highlightsZh } from '@/lib/i18n/locales/highlights/zh';
import type { HighlightsLocaleTranslation } from '@/types/highlight-i18n.types';

/** The app's own Highlight Studio wording in all 13 locales. */
export const HIGHLIGHTS_BY_LOCALE: Readonly<Record<Locale, HighlightsLocaleTranslation>> = {
  [Locale.EN]: highlightsEn,
  [Locale.AR]: highlightsAr,
  [Locale.DE]: highlightsDe,
  [Locale.ES]: highlightsEs,
  [Locale.FA]: highlightsFa,
  [Locale.FR]: highlightsFr,
  [Locale.HI]: highlightsHi,
  [Locale.IT]: highlightsIt,
  [Locale.JA]: highlightsJa,
  [Locale.PT]: highlightsPt,
  [Locale.RU]: highlightsRu,
  [Locale.TH]: highlightsTh,
  [Locale.ZH]: highlightsZh,
};
