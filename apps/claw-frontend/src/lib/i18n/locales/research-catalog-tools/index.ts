import { Locale } from '@/enums/locale.enum';
import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';

import { researchCatalogToolsAr } from './ar';
import { researchCatalogToolsDe } from './de';
import { researchCatalogToolsEn } from './en';
import { researchCatalogToolsEs } from './es';
import { researchCatalogToolsFa } from './fa';
import { researchCatalogToolsFr } from './fr';
import { researchCatalogToolsHi } from './hi';
import { researchCatalogToolsIt } from './it';
import { researchCatalogToolsJa } from './ja';
import { researchCatalogToolsPt } from './pt';
import { researchCatalogToolsRu } from './ru';
import { researchCatalogToolsTh } from './th';
import { researchCatalogToolsZh } from './zh';

/** The catalogue tools admin text in all 13 languages. A new language is a compile error until it is added here. */
export const researchCatalogToolsTranslations: Readonly<
  Record<Locale, ResearchCatalogToolsTranslation>
> = {
  [Locale.EN]: researchCatalogToolsEn,
  [Locale.AR]: researchCatalogToolsAr,
  [Locale.FR]: researchCatalogToolsFr,
  [Locale.IT]: researchCatalogToolsIt,
  [Locale.DE]: researchCatalogToolsDe,
  [Locale.ES]: researchCatalogToolsEs,
  [Locale.RU]: researchCatalogToolsRu,
  [Locale.PT]: researchCatalogToolsPt,
  [Locale.HI]: researchCatalogToolsHi,
  [Locale.JA]: researchCatalogToolsJa,
  [Locale.TH]: researchCatalogToolsTh,
  [Locale.ZH]: researchCatalogToolsZh,
  [Locale.FA]: researchCatalogToolsFa,
};
