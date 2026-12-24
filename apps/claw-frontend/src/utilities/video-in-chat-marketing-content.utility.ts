import { VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE } from '@/constants/video-in-chat-marketing-content.constants';
import type { Locale } from '@/enums/locale.enum';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** The voice and video in chat copy for one locale, falling back to English for a bad runtime string. */
export function getVideoInChatMarketingContent(locale: Locale): VideoInChatMarketingDictionary {
  return (
    VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[locale] ??
    VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[DEFAULT_LOCALE]
  );
}
