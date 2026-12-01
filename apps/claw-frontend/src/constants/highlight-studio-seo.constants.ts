import { AR_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/ar.constants';
import { DE_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/de.constants';
import { EN_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/en.constants';
import { ES_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/es.constants';
import { FA_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/fa.constants';
import { FR_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/fr.constants';
import { HI_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/hi.constants';
import { IT_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/it.constants';
import { JA_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/ja.constants';
import { PT_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/pt.constants';
import { RU_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/ru.constants';
import { TH_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/th.constants';
import { ZH_HIGHLIGHT_STUDIO_MARKETING_SEO } from '@/constants/highlight-studio-marketing-content/zh.constants';
import { HIGHLIGHT_STUDIO_SLUG } from '@/constants/highlight-studio-marketing.constants';
import { Locale } from '@/enums/locale.enum';
import type { PublicPageSeoCopy } from '@/types/content-registry.types';

function bySlug(copy: PublicPageSeoCopy): Readonly<Record<string, PublicPageSeoCopy>> {
  return { [HIGHLIGHT_STUDIO_SLUG]: copy };
}

/**
 * SEO copy for the public Highlight Studio page, 13 locales, keyed by slug. The text is written
 * beside the page copy in `highlight-studio-marketing-content/<locale>.constants.ts` and imported
 * by name, so the metadata path does not pull the page body with it. Registered in
 * `CLUSTER_SEO_SOURCES`.
 */
export const HIGHLIGHT_STUDIO_SEO_BY_LOCALE: Readonly<
  Record<Locale, Readonly<Record<string, PublicPageSeoCopy>>>
> = {
  [Locale.EN]: bySlug(EN_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.AR]: bySlug(AR_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.FR]: bySlug(FR_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.IT]: bySlug(IT_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.DE]: bySlug(DE_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.ES]: bySlug(ES_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.RU]: bySlug(RU_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.PT]: bySlug(PT_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.HI]: bySlug(HI_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.JA]: bySlug(JA_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.TH]: bySlug(TH_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.FA]: bySlug(FA_HIGHLIGHT_STUDIO_MARKETING_SEO),
  [Locale.ZH]: bySlug(ZH_HIGHLIGHT_STUDIO_MARKETING_SEO),
};
