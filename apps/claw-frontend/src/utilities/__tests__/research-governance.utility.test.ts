import { describe, expect, it } from 'vitest';

import { ResearchCostGroupBy, ResearchThreadRefKind } from '@/enums/research-governance.enum';
import type { ResearchCostReport } from '@/types/research-governance.types';
import {
  costTableRows,
  draftToPlanRequest,
  draftToSettingsRequest,
  isPlanDraftDirty,
  settingsToDraft,
  usdTextToMicroUsd,
} from '@/utilities/research-governance.utility';

const settings = {
  level5Enabled: false,
  fallbackMaxDepth: 3,
  levelBudgets: [1, 2, 4, 6, 10, 14].map((queries) => ({ queries, pages: 8 })),
  unitCosts: { search: { TAVILY: 8000 }, platformCall: 0, pageFetch: 100, pageExtract: 0 },
  updatedBy: null,
  updatedAt: null,
};

describe('research governance forms', () => {
  it('reads prices in USD and sends micro-USD', () => {
    expect(usdTextToMicroUsd('0.008', 10)).toBe(8000);
    expect(usdTextToMicroUsd('', 10)).toBeNull();
    expect(usdTextToMicroUsd('-1', 10)).toBeNull();
    expect(usdTextToMicroUsd('11', 10)).toBeNull();
    expect(usdTextToMicroUsd('abc', 10)).toBeNull();
  });

  it('round-trips the stored settings, leaving unpriced providers out', () => {
    expect(draftToSettingsRequest(settingsToDraft(settings))).toEqual({
      level5Enabled: false,
      fallbackMaxDepth: 3,
      levelBudgets: settings.levelBudgets,
      unitCosts: settings.unitCosts,
    });
  });

  it('saves the built-in table, whose deepest level reads 22 pages', () => {
    const builtIn = [8, 8, 8, 14, 18, 22].map((pages, index) => ({
      queries: [1, 2, 4, 6, 10, 14][index] ?? 1,
      pages,
    }));
    const request = draftToSettingsRequest(settingsToDraft({ ...settings, levelBudgets: builtIn }));

    expect(request?.levelBudgets).toEqual(builtIn);
  });

  it('refuses one page over the bound of the service', () => {
    const draft = settingsToDraft(settings);
    draft.levels = [...draft.levels.slice(0, 5), { queries: '14', pages: '31' }];

    expect(draftToSettingsRequest(draft)).toBeNull();
  });

  it('saves the source comparison daily limit in micro-USD, and leaves it alone when empty', () => {
    const stored = settingsToDraft({ ...settings, claimCheckDailyCapMicroUsd: 1_500_000 });

    expect(stored.claimCheckDailyCap).toBe('1.5');
    expect(draftToSettingsRequest(stored)?.claimCheckDailyCapMicroUsd).toBe(1_500_000);
    expect(
      draftToSettingsRequest({ ...stored, claimCheckDailyCap: '0' })?.claimCheckDailyCapMicroUsd,
    ).toBe(0);
    expect(draftToSettingsRequest({ ...stored, claimCheckDailyCap: '101' })).toBeNull();
    expect(draftToSettingsRequest(settingsToDraft(settings))).not.toHaveProperty(
      'claimCheckDailyCapMicroUsd',
    );
  });

  it.each([
    ['a level over the ceiling', { queries: '99', pages: '8' }],
    ['fewer pages than today', { queries: '14', pages: '2' }],
    ['a deeper level with less than the one before', { queries: '1', pages: '8' }],
    ['an empty box', { queries: '', pages: '8' }],
  ])('refuses %s', (_name, last) => {
    const draft = settingsToDraft(settings);
    draft.levels = [...draft.levels.slice(0, 5), last];

    expect(draftToSettingsRequest(draft)).toBeNull();
  });

  it('refuses a price it cannot read instead of saving it as free', () => {
    expect(draftToSettingsRequest({ ...settingsToDraft(settings), fetchPrice: '1,5' })).toBeNull();
  });

  it('sends no money cap for an empty budget box, and refuses an unreadable one', () => {
    expect(draftToPlanRequest({ maxDepth: 4, deepRuns: '20', budget: '' })).toEqual({
      maxDepth: 4,
      monthlyDeepRuns: 20,
      monthlyBudgetMicroUsd: null,
    });
    expect(draftToPlanRequest({ maxDepth: 4, deepRuns: '20', budget: '2.5' })).toMatchObject({
      monthlyBudgetMicroUsd: 2_500_000,
    });
    expect(draftToPlanRequest({ maxDepth: 4, deepRuns: '20', budget: 'ten' })).toBeNull();
    expect(draftToPlanRequest({ maxDepth: 4, deepRuns: '-1', budget: '' })).toBeNull();
  });

  it('knows when a plan row was changed', () => {
    const plan = { planSlug: 'pro', maxDepth: 4, monthlyDeepRuns: 40, monthlyBudgetMicroUsd: null };

    expect(isPlanDraftDirty(plan, { maxDepth: 4, deepRuns: '40', budget: '' })).toBe(false);
    expect(isPlanDraftDirty(plan, { maxDepth: 4, deepRuns: '41', budget: '' })).toBe(true);
  });

  it('labels a background job apart from a chat thread and keeps row keys unique', () => {
    const sums = {
      searchCalls: 1,
      platformCalls: 0,
      pageFetches: 0,
      pageExtracts: 0,
      costMicroUsd: 0,
      runs: 1,
      deepRuns: 0,
      lastAt: null,
      userId: 'u1',
    };
    const report: ResearchCostReport = {
      days: 30,
      since: '2026-11-01T00:00:00.000Z',
      totals: sums,
      pricesSet: false,
      users: [],
      threads: [
        { ...sums, refKind: ResearchThreadRefKind.CHAT_THREAD, ref: 'abc' },
        { ...sums, refKind: ResearchThreadRefKind.JOB, ref: 'abc' },
      ],
    };

    const rows = costTableRows(
      report,
      ResearchCostGroupBy.THREAD,
      (key, params) => `${key}:${String(params?.['ref'] ?? '')}`,
    );

    expect(rows.map((row) => row.label)).toEqual(['abc', 'researchGovernance.costs.jobRef:abc']);
    expect(new Set(rows.map((row) => row.key)).size).toBe(2);
  });
});
