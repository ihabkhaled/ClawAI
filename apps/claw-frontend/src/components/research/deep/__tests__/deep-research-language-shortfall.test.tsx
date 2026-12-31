import {
  DEEP_RESEARCH_LANGUAGES,
  DeepResearchDateScope,
  DeepResearchLanguageScope,
} from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DeepResearchScopeFields } from '@/components/research/deep/deep-research-scope-fields';
import type { DeepResearchScopeDraft } from '@/types/deep-research.types';

const show = (draft: Partial<DeepResearchScopeDraft>, searches?: number) =>
  render(
    <DeepResearchScopeFields
      t={(key, params) => `${key} ${JSON.stringify(params ?? {})}`}
      locale="en"
      draft={{
        languageScope: DeepResearchLanguageScope.AUTOMATIC,
        researchLanguages: [],
        dateScope: DeepResearchDateScope.AUTO,
        dateFrom: '',
        dateTo: '',
        ...draft,
      }}
      onChange={() => {}}
      searches={searches}
    />,
  );
const warning = () => screen.queryByTestId('deep-language-shortfall');

describe('more languages than searches', () => {
  it('says before the start how many languages will not be searched', () => {
    show({ languageScope: DeepResearchLanguageScope.ALL }, 20);
    expect(warning()?.textContent).toContain(
      `"languages":${DEEP_RESEARCH_LANGUAGES.length},"searches":20,"missing":${DEEP_RESEARCH_LANGUAGES.length - 20}`,
    );
  });

  it.each([
    ['one search for each chosen language', { researchLanguages: ['en', 'ar'] }, 2],
    ['an unknown number of searches', { researchLanguages: ['en', 'ar'] }, undefined],
  ])('says nothing for %s', (_name, draft, searches) => {
    show({ languageScope: DeepResearchLanguageScope.CHOSEN, ...draft }, searches);
    expect(warning()).toBeNull();
  });

  it('counts chosen languages only while that choice is active', () => {
    show({ researchLanguages: ['en', 'ar', 'de'] }, 1);
    expect(warning()).toBeNull();
  });
});
