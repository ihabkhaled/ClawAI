import { Locale } from '@/enums/locale.enum';
import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

import {
  AR_VIDEO_IN_CHAT_MARKETING_CONTENT,
  AR_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/ar.constants';
import {
  DE_VIDEO_IN_CHAT_MARKETING_CONTENT,
  DE_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/de.constants';
import {
  EN_VIDEO_IN_CHAT_MARKETING_CONTENT,
  EN_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/en.constants';
import {
  ES_VIDEO_IN_CHAT_MARKETING_CONTENT,
  ES_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/es.constants';
import {
  FA_VIDEO_IN_CHAT_MARKETING_CONTENT,
  FA_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/fa.constants';
import {
  FR_VIDEO_IN_CHAT_MARKETING_CONTENT,
  FR_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/fr.constants';
import {
  HI_VIDEO_IN_CHAT_MARKETING_CONTENT,
  HI_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/hi.constants';
import {
  IT_VIDEO_IN_CHAT_MARKETING_CONTENT,
  IT_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/it.constants';
import {
  JA_VIDEO_IN_CHAT_MARKETING_CONTENT,
  JA_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/ja.constants';
import {
  PT_VIDEO_IN_CHAT_MARKETING_CONTENT,
  PT_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/pt.constants';
import {
  RU_VIDEO_IN_CHAT_MARKETING_CONTENT,
  RU_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/ru.constants';
import {
  TH_VIDEO_IN_CHAT_MARKETING_CONTENT,
  TH_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/th.constants';
import {
  ZH_VIDEO_IN_CHAT_MARKETING_CONTENT,
  ZH_VIDEO_IN_CHAT_MARKETING_SEO,
} from './video-in-chat-marketing-content/zh.constants';

/** Voice and video in chat page copy, translated per locale. */
export const VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE: Record<
  Locale,
  VideoInChatMarketingDictionary
> = {
  [Locale.AR]: AR_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.DE]: DE_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.EN]: EN_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.ES]: ES_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.FA]: FA_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.FR]: FR_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.HI]: HI_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.IT]: IT_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.JA]: JA_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.PT]: PT_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.RU]: RU_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.TH]: TH_VIDEO_IN_CHAT_MARKETING_CONTENT,
  [Locale.ZH]: ZH_VIDEO_IN_CHAT_MARKETING_CONTENT,
};

/**
 * SEO copy for the public page, 13 locales. Keyed by slug and registered in `CLUSTER_SEO_SOURCES`
 * through `video-in-chat-seo.constants.ts`; the page still has no registry entry until
 * `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` is true.
 */
export const VIDEO_IN_CHAT_MARKETING_SEO_BY_LOCALE: Record<Locale, PublicPageSeoCopy> = {
  [Locale.AR]: AR_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.DE]: DE_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.EN]: EN_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.ES]: ES_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.FA]: FA_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.FR]: FR_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.HI]: HI_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.IT]: IT_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.JA]: JA_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.PT]: PT_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.RU]: RU_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.TH]: TH_VIDEO_IN_CHAT_MARKETING_SEO,
  [Locale.ZH]: ZH_VIDEO_IN_CHAT_MARKETING_SEO,
};
