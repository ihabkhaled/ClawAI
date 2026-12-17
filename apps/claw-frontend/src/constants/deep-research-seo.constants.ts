import { AR_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/ar.constants';
import { DE_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/de.constants';
import { EN_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/en.constants';
import { ES_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/es.constants';
import { FA_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/fa.constants';
import { FR_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/fr.constants';
import { HI_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/hi.constants';
import { IT_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/it.constants';
import { JA_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/ja.constants';
import { PT_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/pt.constants';
import { RU_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/ru.constants';
import { TH_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/th.constants';
import { ZH_DEEP_RESEARCH_MARKETING_SEO } from '@/constants/deep-research-marketing-content/zh.constants';
import {
  DEEP_RESEARCH_SLUG,
  READING_THE_WEB_SLUG,
} from '@/constants/deep-research-marketing.constants';
import { AR_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/ar.constants';
import { DE_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/de.constants';
import { EN_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/en.constants';
import { ES_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/es.constants';
import { FA_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/fa.constants';
import { FR_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/fr.constants';
import { HI_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/hi.constants';
import { IT_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/it.constants';
import { JA_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/ja.constants';
import { PT_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/pt.constants';
import { RU_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/ru.constants';
import { TH_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/th.constants';
import { ZH_READING_THE_WEB_SEO } from '@/constants/reading-the-web-content/zh.constants';
import { Locale } from '@/enums/locale.enum';
import type { PublicPageSeoCopy } from '@/types/content-registry.types';

function bySlug(
  deepResearch: PublicPageSeoCopy,
  readingTheWeb: PublicPageSeoCopy,
): Readonly<Record<string, PublicPageSeoCopy>> {
  return { [DEEP_RESEARCH_SLUG]: deepResearch, [READING_THE_WEB_SLUG]: readingTheWeb };
}

/**
 * SEO copy for the public Deep research page and the "How we read the web" page, 13 locales, keyed
 * by slug. Written beside the page copy and imported by name so the metadata path does not pull the
 * page bodies. Registered in `CLUSTER_SEO_SOURCES`.
 */
export const DEEP_RESEARCH_SEO_BY_LOCALE: Readonly<
  Record<Locale, Readonly<Record<string, PublicPageSeoCopy>>>
> = {
  [Locale.AR]: bySlug(AR_DEEP_RESEARCH_MARKETING_SEO, AR_READING_THE_WEB_SEO),
  [Locale.DE]: bySlug(DE_DEEP_RESEARCH_MARKETING_SEO, DE_READING_THE_WEB_SEO),
  [Locale.EN]: bySlug(EN_DEEP_RESEARCH_MARKETING_SEO, EN_READING_THE_WEB_SEO),
  [Locale.ES]: bySlug(ES_DEEP_RESEARCH_MARKETING_SEO, ES_READING_THE_WEB_SEO),
  [Locale.FA]: bySlug(FA_DEEP_RESEARCH_MARKETING_SEO, FA_READING_THE_WEB_SEO),
  [Locale.FR]: bySlug(FR_DEEP_RESEARCH_MARKETING_SEO, FR_READING_THE_WEB_SEO),
  [Locale.HI]: bySlug(HI_DEEP_RESEARCH_MARKETING_SEO, HI_READING_THE_WEB_SEO),
  [Locale.IT]: bySlug(IT_DEEP_RESEARCH_MARKETING_SEO, IT_READING_THE_WEB_SEO),
  [Locale.JA]: bySlug(JA_DEEP_RESEARCH_MARKETING_SEO, JA_READING_THE_WEB_SEO),
  [Locale.PT]: bySlug(PT_DEEP_RESEARCH_MARKETING_SEO, PT_READING_THE_WEB_SEO),
  [Locale.RU]: bySlug(RU_DEEP_RESEARCH_MARKETING_SEO, RU_READING_THE_WEB_SEO),
  [Locale.TH]: bySlug(TH_DEEP_RESEARCH_MARKETING_SEO, TH_READING_THE_WEB_SEO),
  [Locale.ZH]: bySlug(ZH_DEEP_RESEARCH_MARKETING_SEO, ZH_READING_THE_WEB_SEO),
};
