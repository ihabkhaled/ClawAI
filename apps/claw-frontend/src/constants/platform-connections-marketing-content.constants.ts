import { Locale } from '@/enums/locale.enum';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

import { AR_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/ar.constants';
import { DE_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/de.constants';
import { EN_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/en.constants';
import { ES_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/es.constants';
import { FA_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/fa.constants';
import { FR_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/fr.constants';
import { HI_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/hi.constants';
import { IT_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/it.constants';
import { JA_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/ja.constants';
import { PT_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/pt.constants';
import { RU_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/ru.constants';
import { TH_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/th.constants';
import { ZH_PLATFORM_CONNECTIONS_MARKETING_CONTENT } from './platform-connections-marketing-content/zh.constants';

/** Platform connections page copy, translated per locale. */
export const PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE: Record<
  Locale,
  PlatformConnectionsMarketingDictionary
> = {
  [Locale.EN]: EN_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.AR]: AR_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.FR]: FR_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.IT]: IT_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.DE]: DE_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.ES]: ES_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.RU]: RU_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.PT]: PT_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.HI]: HI_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.JA]: JA_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.TH]: TH_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.FA]: FA_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
  [Locale.ZH]: ZH_PLATFORM_CONNECTIONS_MARKETING_CONTENT,
};
