import { Locale } from '@/enums/locale.enum';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';

import { AR_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/ar.constants';
import { DE_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/de.constants';
import { EN_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/en.constants';
import { ES_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/es.constants';
import { FA_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/fa.constants';
import { FR_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/fr.constants';
import { HI_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/hi.constants';
import { IT_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/it.constants';
import { JA_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/ja.constants';
import { PT_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/pt.constants';
import { RU_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/ru.constants';
import { TH_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/th.constants';
import { ZH_HIGHLIGHT_STUDIO_MARKETING_CONTENT } from './highlight-studio-marketing-content/zh.constants';

/** Highlight Studio page copy, translated per locale. */
export const HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE: Record<
  Locale,
  HighlightStudioMarketingDictionary
> = {
  [Locale.EN]: EN_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.AR]: AR_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.FR]: FR_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.IT]: IT_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.DE]: DE_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.ES]: ES_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.RU]: RU_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.PT]: PT_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.HI]: HI_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.JA]: JA_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.TH]: TH_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.FA]: FA_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
  [Locale.ZH]: ZH_HIGHLIGHT_STUDIO_MARKETING_CONTENT,
};
