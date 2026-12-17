import { Locale } from '@/enums/locale.enum';
import type { ResearchCatalogTranslation } from '@/types/research-catalog-i18n.types';

import { researchCatalogAr } from './ar';
import { researchCatalogDe } from './de';
import { researchCatalogEn } from './en';
import { researchCatalogEs } from './es';
import { researchCatalogFa } from './fa';
import { researchCatalogFr } from './fr';
import { researchCatalogHi } from './hi';
import { researchCatalogIt } from './it';
import { researchCatalogJa } from './ja';
import { researchCatalogPt } from './pt';
import { researchCatalogRu } from './ru';
import { researchCatalogTh } from './th';
import { researchCatalogZh } from './zh';

/** The catalogue admin text in all 13 languages. A new language is a compile error until it is added here. */
export const researchCatalogTranslations: Readonly<Record<Locale, ResearchCatalogTranslation>> = {
  [Locale.EN]: researchCatalogEn,
  [Locale.AR]: researchCatalogAr,
  [Locale.FR]: researchCatalogFr,
  [Locale.IT]: researchCatalogIt,
  [Locale.DE]: researchCatalogDe,
  [Locale.ES]: researchCatalogEs,
  [Locale.RU]: researchCatalogRu,
  [Locale.PT]: researchCatalogPt,
  [Locale.HI]: researchCatalogHi,
  [Locale.JA]: researchCatalogJa,
  [Locale.TH]: researchCatalogTh,
  [Locale.FA]: researchCatalogFa,
  [Locale.ZH]: researchCatalogZh,
};
