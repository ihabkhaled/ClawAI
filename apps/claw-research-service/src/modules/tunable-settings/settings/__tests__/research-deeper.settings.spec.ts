import {
  findRelationViolations,
  SettingAppliesAt,
  SettingFailMode,
  SettingType,
  validateValue,
} from '@claw/shared-settings';

import { researchSettingsRegistry } from '../research.settings';

const { settings } = researchSettingsRegistry;

describe('deeper research settings (2026-12-16)', () => {
  // [property, key, default, min, max]
  it.each([
    ['mergedResultsCap', 'research.search.mergedResultsCap', 16, 8, 40],
    ['resultsPerProviderSearch', 'research.search.resultsSearchOnly', 10, 1, 25],
    ['resultsPerProviderFetch', 'research.search.resultsSearchThenFetch', 10, 1, 25],
    ['resultsPerProviderExtract', 'research.search.resultsSearchAndExtract', 10, 1, 25],
    ['searchAutoCeilingMs', 'research.search.autoCeilingMs', 20_000, 5_000, 22_000],
    ['paidExpansionMaxPerRun', 'research.search.paidExpansionMaxPerRun', 2, 0, 4],
    ['exaMaxCharacters', 'research.search.exaMaxCharacters', 4_000, 500, 20_000],
    ['serpApiExtraRows', 'research.search.serpApiExtraRows', 5, 0, 10],
    ['providerContentMinChars', 'research.providerContentMinChars', 1_500, 300, 12_000],
    ['fetchTopN', 'research.pages.fetchTopN', 12, 4, 30],
    ['fetchMaxPerHost', 'research.pages.maxPerHost', 2, 1, 4],
    ['fetchConcurrency', 'research.pages.concurrency', 6, 2, 12],
    ['fetchPhaseDeadlineMs', 'research.pages.phaseDeadlineMs', 30_000, 10_000, 45_000],
    ['runWorkDeadlineMs', 'research.run.workDeadlineMs', 52_000, 45_000, 53_500],
  ] as const)('%s (%s) seeds %i and is bounded %i - %i', (name, key, value, min, max) => {
    const definition = settings[name];
    expect(definition.key).toBe(key);
    expect(definition.default).toBe(value);
    expect([definition.min, definition.max]).toEqual([min, max]);
    expect(definition.failMode).toBe(SettingFailMode.Default);
    expect(validateValue(definition, value).ok).toBe(true);
    expect(validateValue(definition, min).ok).toBe(true);
    expect(validateValue(definition, max).ok).toBe(true);
    expect(validateValue(definition, min - 1).ok).toBe(false);
    expect(validateValue(definition, max + 1).ok).toBe(false);
  });

  it('keeps useProviderContent a boolean that starts on and applies on the next run', () => {
    expect(settings.useProviderContent.key).toBe('research.useProviderContent');
    expect(settings.useProviderContent.type).toBe(SettingType.Bool);
    expect(settings.useProviderContent.default).toBe(true);
    expect(settings.useProviderContent.appliesAt).toBe(SettingAppliesAt.NextRun);
    expect(validateValue(settings.useProviderContent, 'yes').ok).toBe(false);
  });

  it('defaults the values it did not change to what the code always used', () => {
    expect(settings.fetchMaxPerHost.default).toBe(2); // EVIDENCE_FETCH_MAX_PER_HOST
    expect(settings.fetchConcurrency.default).toBe(6); // EVIDENCE_FETCH_CONCURRENCY
    expect(settings.fetchPhaseDeadlineMs.default).toBe(30_000); // EVIDENCE_FETCH_PHASE_DEADLINE_MS
    expect(settings.runWorkDeadlineMs.default).toBe(52_000); // RESEARCH_RUN_WORK_DEADLINE_MS
    expect(settings.searchAutoCeilingMs.default).toBe(20_000); // SEARCH_AUTO_CEILING_MS
  });

  it('seeds the depth tables: queries unchanged, pages raised, Google depth 1 reads two pages', () => {
    const depth = [0, 1, 2, 3, 4, 5].map((n) => [
      settings[`depthQueries${String(n) as '0'}`].default,
      settings[`depthPages${String(n) as '0'}`].default,
      settings[`googleQueries${String(n) as '0'}`].default,
      settings[`googlePages${String(n) as '0'}`].default,
    ]);
    expect(depth.map((row) => row[0])).toEqual([1, 2, 4, 6, 10, 14]); // RESEARCH_DEPTH_BUDGETS.queries
    expect(depth.map((row) => row[1])).toEqual([12, 12, 12, 14, 18, 22]); // pages: was 8 8 8 12 16 20
    expect(depth.map((row) => row[2])).toEqual([1, 1, 2, 3, 4, 6]); // RESEARCH_GOOGLE_BUDGETS.queries
    expect(depth.map((row) => row[3])).toEqual([1, 2, 2, 2, 3, 5]); // primaryPages: was 1 1 1 2 3 5
    for (const n of [0, 1, 2, 3, 4, 5] as const) {
      expect(validateValue(settings[`googleQueries${String(n) as '0'}`], 21).ok).toBe(false);
      expect(validateValue(settings[`googlePages${String(n) as '0'}`], 0).ok).toBe(false);
    }
  });

  it('holds every description inside the 500-character limit and under a group', () => {
    for (const definition of researchSettingsRegistry.definitions) {
      expect(definition.description.length).toBeLessThanOrEqual(500);
      expect(definition.group.length).toBeGreaterThan(0);
    }
  });

  it('declares the two relations and refuses a pair that breaks them', () => {
    const defaults = new Map(
      researchSettingsRegistry.definitions.map((definition) => [
        definition.key,
        definition.default,
      ]),
    );
    expect(researchSettingsRegistry.relations).toHaveLength(3);
    expect(findRelationViolations(researchSettingsRegistry.relations, defaults)).toEqual([]);
    // extract below search-only
    const extractLow = new Map(defaults).set('research.search.resultsSearchAndExtract', 5);
    expect(findRelationViolations(researchSettingsRegistry.relations, extractLow)).toHaveLength(1);
    // page phase longer than the run
    const phaseLong = new Map(defaults)
      .set('research.pages.phaseDeadlineMs', 45_000)
      .set('research.run.workDeadlineMs', 40_000);
    expect(findRelationViolations(researchSettingsRegistry.relations, phaseLong)).toHaveLength(1);
  });

  it('keeps the paid keys dangerous so a wrong edit needs the stricter permission', () => {
    expect(settings.paidExpansionMaxPerRun.danger).toBe('dangerous');
    expect(settings.googleQueries3.danger).toBe('dangerous');
    expect(settings.googlePages3.danger).toBe('dangerous');
  });
});
