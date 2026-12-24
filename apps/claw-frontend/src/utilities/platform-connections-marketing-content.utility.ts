import { PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE } from '@/constants/platform-connections-marketing-content.constants';
import type { Locale } from '@/enums/locale.enum';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

/** The platform-connections copy for one locale, falling back to English for a bad runtime string. */
export function getPlatformConnectionsMarketingContent(
  locale: Locale,
): PlatformConnectionsMarketingDictionary {
  return (
    PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[locale] ??
    PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[DEFAULT_LOCALE]
  );
}
