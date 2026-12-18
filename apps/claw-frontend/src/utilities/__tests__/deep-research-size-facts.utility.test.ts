import { describe, expect, it } from 'vitest';

import type { RegistrySettingView } from '@/types/registry-settings.types';
import { buildDeepResearchSizeFacts } from '@/utilities/deep-research-size-facts.utility';

function item(key: string, value: RegistrySettingView['value']): RegistrySettingView {
  return { key, value } as RegistrySettingView;
}

const STANDARD = [
  item('research.deepAdmission.standardMaxQueries', 300),
  item('research.deepAdmission.standardMaxPages', 300),
  item('research.deepAdmission.standardMaxMinutes', 60),
];
const LARGE = [
  item('research.deepAdmission.largeMaxQueries', 600),
  item('research.deepAdmission.largeMaxPages', 1000),
  item('research.deepAdmission.largeMaxMinutes', 120),
];

describe('buildDeepResearchSizeFacts', () => {
  it('reads both sizes from the live research settings', () => {
    expect(buildDeepResearchSizeFacts([...STANDARD, ...LARGE])).toEqual({
      STANDARD: { searches: 300, pages: 300, minutes: 60 },
      LARGE: { searches: 600, pages: 1000, minutes: 120 },
    });
  });

  it('follows an edited value, including one that arrives as text', () => {
    const edited = [
      item('research.deepAdmission.standardMaxPages', '450'),
      ...STANDARD.slice(0, 1),
      ...STANDARD.slice(2),
    ];

    expect(buildDeepResearchSizeFacts(edited)?.STANDARD).toEqual({
      searches: 300,
      pages: 450,
      minutes: 60,
    });
  });

  it('leaves a size out when one of its three numbers is missing or unusable', () => {
    const partial = [
      ...STANDARD.slice(0, 2),
      item('research.deepAdmission.standardMaxMinutes', 'soon'),
      ...LARGE,
    ];

    expect(buildDeepResearchSizeFacts(partial)).toEqual({
      STANDARD: null,
      LARGE: { searches: 600, pages: 1000, minutes: 120 },
    });
  });

  it('is null when nothing can be read (not loaded, not allowed, or renamed)', () => {
    expect(buildDeepResearchSizeFacts([])).toBeNull();
    expect(
      buildDeepResearchSizeFacts([item('research.deepAdmission.standardMaxQueries', true)]),
    ).toBeNull();
  });
});
