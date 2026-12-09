import { describe, expect, it } from 'vitest';

import {
  draftToPlanRequest,
  draftToSettingsRequest,
  isPlanDraftDirty,
  planToDraft,
  settingsToDraft,
} from '@/utilities/research-governance.utility';

const settings = {
  level5Enabled: false,
  fallbackMaxDepth: 3,
  mediaTranscriptionEnabled: true,
  levelBudgets: [1, 2, 4, 6, 10, 14].map((queries) => ({ queries, pages: 8 })),
  unitCosts: { search: {}, platformCall: 0, pageFetch: 0, pageExtract: 0 },
  updatedBy: null,
  updatedAt: null,
};
const plan = {
  planSlug: 'pro',
  maxDepth: 4,
  monthlyDeepRuns: 40,
  monthlyBudgetMicroUsd: null,
  monthlyMediaMinutes: 60,
};

describe('research budgets: speech to text for linked media (ADR-251)', () => {
  it('sends the switch, and leaves it alone on an older service', () => {
    const draft = settingsToDraft(settings);
    expect(draftToSettingsRequest({ ...draft, mediaTranscriptionEnabled: false })).toMatchObject({
      mediaTranscriptionEnabled: false,
    });
    const { mediaTranscriptionEnabled: _omitted, ...older } = settings;
    expect(draftToSettingsRequest(settingsToDraft(older))).not.toHaveProperty(
      'mediaTranscriptionEnabled',
    );
  });

  it('sends the platform content switch, and leaves it alone on an older service', () => {
    const draft = settingsToDraft({ ...settings, platformContentEnabled: true });
    expect(draftToSettingsRequest({ ...draft, platformContentEnabled: false })).toMatchObject({
      platformContentEnabled: false,
    });
    expect(draftToSettingsRequest(settingsToDraft(settings))).not.toHaveProperty(
      'platformContentEnabled',
    );
  });

  it('round-trips a plan’s media minutes and sees a change', () => {
    const draft = planToDraft(plan);
    expect(draft.mediaMinutes).toBe('60');
    expect(draftToPlanRequest(draft)).toMatchObject({ monthlyMediaMinutes: 60 });
    expect(isPlanDraftDirty(plan, draft)).toBe(false);
    expect(isPlanDraftDirty(plan, { ...draft, mediaMinutes: '61' })).toBe(true);
  });

  it.each(['-1', '1.5', '10001', 'ten', ''])('refuses "%s" minutes', (mediaMinutes) => {
    expect(draftToPlanRequest({ ...planToDraft(plan), mediaMinutes })).toBeNull();
  });
});
