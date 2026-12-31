import { DEEP_RESEARCH_LANGUAGES, DeepResearchLanguageScope } from '@claw/shared-types';

import type { DeepResearchScopeDraft } from '@/types/deep-research.types';

/** The language's own name in the reader's interface language; the tag when the platform has no name. */
export function researchLanguageName(tag: string, locale: string): string {
  return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) ?? tag;
}

/** The languages asked for that a job of so many searches cannot even start on; null = every one gets a search. */
export function languageShortfallOf(
  draft: Pick<DeepResearchScopeDraft, 'languageScope' | 'researchLanguages'>,
  searches: number | undefined,
): { languages: number; searches: number; missing: number } | null {
  const languages =
    draft.languageScope === DeepResearchLanguageScope.ALL
      ? DEEP_RESEARCH_LANGUAGES.length
      : draft.researchLanguages.length;
  const counts =
    draft.languageScope === DeepResearchLanguageScope.ALL ||
    draft.languageScope === DeepResearchLanguageScope.CHOSEN;
  return !counts || searches === undefined || languages <= searches
    ? null
    : { languages, searches, missing: languages - searches };
}
