import { AR_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/ar.constants';
import { DE_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/de.constants';
import { EN_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/en.constants';
import { ES_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/es.constants';
import { FA_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/fa.constants';
import { FR_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/fr.constants';
import { HI_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/hi.constants';
import { IT_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/it.constants';
import { JA_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/ja.constants';
import { PT_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/pt.constants';
import { RU_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/ru.constants';
import { TH_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/th.constants';
import { ZH_PLATFORM_CONNECTIONS_MARKETING_SEO } from '@/constants/platform-connections-marketing-content/zh.constants';
import { PLATFORM_CONNECTIONS_SLUG } from '@/constants/platform-connections-marketing.constants';
import { Locale } from '@/enums/locale.enum';
import type { PublicPageSeoCopy } from '@/types/content-registry.types';

function bySlug(copy: PublicPageSeoCopy): Readonly<Record<string, PublicPageSeoCopy>> {
  return { [PLATFORM_CONNECTIONS_SLUG]: copy };
}

/**
 * SEO copy for the public platform-connections page, 13 locales, keyed by slug. Written beside the page copy in
 * `platform-connections-marketing-content/<locale>.constants.ts`. Registered in `CLUSTER_SEO_SOURCES`.
 */
export const PLATFORM_CONNECTIONS_SEO_BY_LOCALE: Readonly<
  Record<Locale, Readonly<Record<string, PublicPageSeoCopy>>>
> = {
  [Locale.EN]: bySlug(EN_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.AR]: bySlug(AR_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.FR]: bySlug(FR_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.IT]: bySlug(IT_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.DE]: bySlug(DE_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.ES]: bySlug(ES_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.RU]: bySlug(RU_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.PT]: bySlug(PT_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.HI]: bySlug(HI_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.JA]: bySlug(JA_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.TH]: bySlug(TH_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.FA]: bySlug(FA_PLATFORM_CONNECTIONS_MARKETING_SEO),
  [Locale.ZH]: bySlug(ZH_PLATFORM_CONNECTIONS_MARKETING_SEO),
};
