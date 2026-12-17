import { describe, expect, it } from 'vitest';

import { ResearchProviderPurpose } from '@/enums/research-provider-catalogue.enum';
import type {
  ResearchProviderKindDetail,
  ResearchProviderKindSummary,
} from '@/types/research-provider-kind.types';
import { researchProviderLabel } from '@/utilities/research-evidence-label.utility';
import {
  researchProviderDefaultBaseUrl,
  researchProviderKindBrand,
  researchProviderKindLabel,
} from '@/utilities/research-provider-kind.utility';

const served: ResearchProviderKindSummary[] = [
  { kind: 'EXA', label: 'Exa', brand: 'Exa', purpose: ResearchProviderPurpose.SEARCH },
  {
    kind: 'SERPAPI',
    label: 'Google / SerpAPI',
    brand: 'SerpApi',
    purpose: ResearchProviderPurpose.SEARCH,
  },
];

describe('served provider kinds in the UI', () => {
  it('names a served kind by its served label', () => {
    expect(researchProviderKindLabel('SERPAPI', served)).toBe('Google / SerpAPI');
  });

  it('falls back to readable words for a kind this build does not know, and before the list loads', () => {
    expect(researchProviderKindLabel('SOME_NEW_KIND', served)).toBe('Some new kind');
    expect(researchProviderKindLabel('EXA', [])).toBe('Exa');
    expect(researchProviderKindLabel('', served)).toBe('');
  });

  it('brand names come from the served list; an unknown kind has none', () => {
    expect(researchProviderKindBrand('SERPAPI', served)).toBe('SerpApi');
    expect(researchProviderKindBrand('SOME_NEW_KIND', served)).toBeNull();
  });

  it('evidence lines use the served brand and say nothing for an unknown kind or an unloaded list', () => {
    expect(researchProviderLabel('SERPAPI', served)).toBe('SerpApi');
    expect(researchProviderLabel('SOME_NEW_KIND', served)).toBeNull();
    expect(researchProviderLabel('EXA')).toBeNull();
  });

  it('the default address comes from the admin view; empty when unknown', () => {
    const details = [
      {
        ...served[0],
        defaultBaseUrl: 'https://api.exa.ai',
        key: 'REQUIRED',
        fields: [],
        engines: [],
      },
    ] as unknown as ResearchProviderKindDetail[];

    expect(researchProviderDefaultBaseUrl('EXA', details)).toBe('https://api.exa.ai');
    expect(researchProviderDefaultBaseUrl('OTHER', details)).toBe('');
  });
});
