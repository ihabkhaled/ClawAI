import {
  DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE,
  READING_THE_WEB_CONTENT_BY_LOCALE,
} from '@/constants/deep-research-marketing-content.constants';
import type { Locale } from '@/enums/locale.enum';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import type {
  DeepResearchMarketingDictionary,
  ReadingTheWebDictionary,
} from '@/types/deep-research-marketing-content.types';

/** The Deep research copy for one locale, falling back to English for a bad runtime string. */
export function getDeepResearchMarketingContent(locale: Locale): DeepResearchMarketingDictionary {
  return (
    DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[locale] ??
    DEEP_RESEARCH_MARKETING_CONTENT_BY_LOCALE[DEFAULT_LOCALE]
  );
}

/** The questions, with the cost answer (always the last one) of the price rule in force. */
export function deepResearchFaq(
  content: DeepResearchMarketingDictionary,
  paidFromCredit: boolean,
): DeepResearchMarketingDictionary['faq'] {
  return paidFromCredit
    ? content.faq.map((entry, index) =>
        index === content.faq.length - 1 ? { ...entry, answer: content.costAnswerPaid } : entry,
      )
    : content.faq;
}

/** The "How we read the web" copy for one locale. */
export function getReadingTheWebContent(locale: Locale): ReadingTheWebDictionary {
  return (
    READING_THE_WEB_CONTENT_BY_LOCALE[locale] ?? READING_THE_WEB_CONTENT_BY_LOCALE[DEFAULT_LOCALE]
  );
}
