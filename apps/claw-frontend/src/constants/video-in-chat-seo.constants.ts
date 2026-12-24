import { VIDEO_IN_CHAT_MARKETING_SEO_BY_LOCALE } from '@/constants/video-in-chat-marketing-content.constants';
import { VIDEO_IN_CHAT_SLUG } from '@/constants/video-in-chat-marketing.constants';
import { Locale } from '@/enums/locale.enum';
import type { PublicPageSeoCopy } from '@/types/content-registry.types';

function bySlug(locale: Locale): Readonly<Record<string, PublicPageSeoCopy>> {
  return { [VIDEO_IN_CHAT_SLUG]: VIDEO_IN_CHAT_MARKETING_SEO_BY_LOCALE[locale] };
}

/**
 * SEO copy for the public video-in-chat page, 13 locales, keyed by slug and written beside the page copy in
 * `video-in-chat-marketing-content/<locale>.constants.ts`. Registered in `CLUSTER_SEO_SOURCES`. The copy
 * existing is harmless while the page is dark: only a registry entry puts a page in a sitemap, and that
 * entry exists only after `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` is true.
 */
export const VIDEO_IN_CHAT_SEO_BY_LOCALE: Readonly<
  Record<Locale, Readonly<Record<string, PublicPageSeoCopy>>>
> = {
  [Locale.EN]: bySlug(Locale.EN),
  [Locale.AR]: bySlug(Locale.AR),
  [Locale.FR]: bySlug(Locale.FR),
  [Locale.IT]: bySlug(Locale.IT),
  [Locale.DE]: bySlug(Locale.DE),
  [Locale.ES]: bySlug(Locale.ES),
  [Locale.RU]: bySlug(Locale.RU),
  [Locale.PT]: bySlug(Locale.PT),
  [Locale.HI]: bySlug(Locale.HI),
  [Locale.JA]: bySlug(Locale.JA),
  [Locale.TH]: bySlug(Locale.TH),
  [Locale.FA]: bySlug(Locale.FA),
  [Locale.ZH]: bySlug(Locale.ZH),
};
