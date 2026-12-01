import { HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE } from '@/constants/highlight-studio-marketing-content.constants';
import { HIGHLIGHT_STUDIO_STEP_SCREENSHOTS } from '@/constants/highlight-studio-marketing.constants';
import type { Locale } from '@/enums/locale.enum';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';
import type { HighlightStudioStepView } from '@/types/highlight-studio-marketing.types';

/** The Highlight Studio copy for one locale, falling back to English for a bad runtime string. */
export function getHighlightStudioMarketingContent(
  locale: Locale,
): HighlightStudioMarketingDictionary {
  return (
    HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale] ??
    HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[DEFAULT_LOCALE]
  );
}

/**
 * Each translated step joined with its screenshot, in order. A step past the end of the list keeps
 * its text and gets no picture rather than a wrong one: a picture that disagrees with the sentence
 * beside it is worse than none.
 */
export function buildHighlightStudioStepViews(
  content: HighlightStudioMarketingDictionary,
): HighlightStudioStepView[] {
  return content.steps.map((step, index) => ({
    ...step,
    screenshot: HIGHLIGHT_STUDIO_STEP_SCREENSHOTS[index] ?? null,
  }));
}
