import { Locale } from '@/enums/locale.enum';
import type {
  DeepResearchMarketingDictionary,
  ReadingTheWebDictionary,
} from '@/types/deep-research-marketing-content.types';

import { AR_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/ar.constants';
import { DE_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/de.constants';
import { EN_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/en.constants';
import { ES_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/es.constants';
import { FA_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/fa.constants';
import { FR_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/fr.constants';
import { HI_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/hi.constants';
import { IT_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/it.constants';
import { JA_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/ja.constants';
import { PT_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/pt.constants';
import { RU_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/ru.constants';
import { TH_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/th.constants';
import { ZH_DEEP_RESEARCH_MARKETING_CONTENT } from './deep-research-marketing-content/zh.constants';
import { AR_READING_THE_WEB_CONTENT } from './reading-the-web-content/ar.constants';
import { DE_READING_THE_WEB_CONTENT } from './reading-the-web-content/de.constants';
import { EN_READING_THE_WEB_CONTENT } from './reading-the-web-content/en.constants';
import { ES_READING_THE_WEB_CONTENT } from './reading-the-web-content/es.constants';
import { FA_READING_THE_WEB_CONTENT } from './reading-the-web-content/fa.constants';
import { FR_READING_THE_WEB_CONTENT } from './reading-the-web-content/fr.constants';
import { HI_READING_THE_WEB_CONTENT } from './reading-the-web-content/hi.constants';
import { IT_READING_THE_WEB_CONTENT } from './reading-the-web-content/it.constants';
import { JA_READING_THE_WEB_CONTENT } from './reading-the-web-content/ja.constants';
import { PT_READING_THE_WEB_CONTENT } from './reading-the-web-content/pt.constants';
import { RU_READING_THE_WEB_CONTENT } from './reading-the-web-content/ru.constants';
import { TH_READING_THE_WEB_CONTENT } from './reading-the-web-content/th.constants';
import { ZH_READING_THE_WEB_CONTENT } from './reading-the-web-content/zh.constants';

/** Deep research page copy, translated per locale. */
export const DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE: Record<
  Locale,
  DeepResearchMarketingDictionary
> = {
  [Locale.AR]: AR_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.DE]: DE_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.EN]: EN_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.ES]: ES_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.FA]: FA_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.FR]: FR_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.HI]: HI_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.IT]: IT_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.JA]: JA_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.PT]: PT_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.RU]: RU_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.TH]: TH_DEEP_RESEARCH_MARKETING_CONTENT,
  [Locale.ZH]: ZH_DEEP_RESEARCH_MARKETING_CONTENT,
};

/** "How we read the web" page copy, translated per locale. */
export const READING_THE_WEB_CONTENT_BY_LOCALE: Record<Locale, ReadingTheWebDictionary> = {
  [Locale.AR]: AR_READING_THE_WEB_CONTENT,
  [Locale.DE]: DE_READING_THE_WEB_CONTENT,
  [Locale.EN]: EN_READING_THE_WEB_CONTENT,
  [Locale.ES]: ES_READING_THE_WEB_CONTENT,
  [Locale.FA]: FA_READING_THE_WEB_CONTENT,
  [Locale.FR]: FR_READING_THE_WEB_CONTENT,
  [Locale.HI]: HI_READING_THE_WEB_CONTENT,
  [Locale.IT]: IT_READING_THE_WEB_CONTENT,
  [Locale.JA]: JA_READING_THE_WEB_CONTENT,
  [Locale.PT]: PT_READING_THE_WEB_CONTENT,
  [Locale.RU]: RU_READING_THE_WEB_CONTENT,
  [Locale.TH]: TH_READING_THE_WEB_CONTENT,
  [Locale.ZH]: ZH_READING_THE_WEB_CONTENT,
};
