import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { researchSettingsRegistry } from '../research.settings';

describe('research settings registry', () => {
  const { settings } = researchSettingsRegistry;

  // The behaviour must not change on deploy: each default is the number the code used before.
  it('defaults crawlDefaultMaxPages to the value CRAWL_DEFAULT_MAX_PAGES had (20)', () => {
    expect(settings.crawlDefaultMaxPages.default).toBe(20);
  });

  it('defaults sourceRetentionDays to the value RESEARCH_SOURCE_RETENTION_DAYS had (30)', () => {
    expect(settings.sourceRetentionDays.default).toBe(30);
  });

  it('pins crawlDefaultMaxPages: 1 - 100 in steps of 1, pages, Crawl group, caution, live, default on failure', () => {
    const pages = settings.crawlDefaultMaxPages;
    expect([pages.min, pages.max, pages.step]).toEqual([1, 100, 1]);
    expect(pages.key).toBe('research.crawlDefaultMaxPages');
    expect(pages.unit).toBe('pages');
    expect(pages.group).toBe('Crawl');
    expect(pages.danger).toBe(SettingDanger.Caution);
    expect(pages.appliesAt).toBe(SettingAppliesAt.Live);
    expect(pages.failMode).toBe(SettingFailMode.Default);
  });

  it('pins sourceRetentionDays: 30 - 90 in steps of 1, days, Retention group, dangerous, next run, default on failure', () => {
    const days = settings.sourceRetentionDays;
    expect([days.min, days.max, days.step]).toEqual([30, 90, 1]);
    expect(days.key).toBe('research.sourceRetentionDays');
    expect(days.unit).toBe('days');
    expect(days.group).toBe('Retention');
    expect(days.danger).toBe(SettingDanger.Dangerous);
    expect(days.appliesAt).toBe(SettingAppliesAt.NextRun);
    expect(days.failMode).toBe(SettingFailMode.Default);
  });

  it('keeps crawlDefaultMaxPages under the fixed 200-page ceiling and refuses 0 and 101 instead of clamping', () => {
    const pages = settings.crawlDefaultMaxPages;
    expect(pages.max).toBeLessThan(200);
    for (const ok of [pages.default, 1, 100]) {
      expect(validateValue(pages, ok).ok).toBe(true);
    }
    for (const bad of [0, 101, 200, 1.5, -1]) {
      expect(validateValue(pages, bad).ok).toBe(false);
    }
  });

  // Raise-only: nothing below the default may ever be accepted, so no admin write, and no stored value, can make
  // the cleanup delete more than it always did.
  it('makes sourceRetentionDays raise-only: its minimum IS its default, and every shorter value is refused', () => {
    const days = settings.sourceRetentionDays;
    expect(days.min).toBe(days.default);
    for (const ok of [30, 31, 60, 90]) {
      expect(validateValue(days, ok).ok).toBe(true);
    }
    for (const bad of [-1, 0, 1, 7, 29, 91, 365, 30.5]) {
      expect(validateValue(days, bad).ok).toBe(false);
    }
  });

  it('describes what, unit, effect and who is affected in plain words', () => {
    const pages = settings.crawlDefaultMaxPages.description;
    expect(pages).toContain('did not name a size');
    expect(pages).toContain('200');
    const days = settings.sourceRetentionDays.description;
    expect(days).toContain('can only be raised');
    expect(days).toContain('cannot be undone');
    expect(days).toContain('account');
  });

  it('keeps the two original keys, under the research scope', () => {
    const keys = [...researchSettingsRegistry.keys()];
    expect(keys).toContain('research.crawlDefaultMaxPages');
    expect(keys).toContain('research.sourceRetentionDays');
    // 2 original + 39 deeper-research keys + 11 deep-worker keys + 19 admission keys + 37 deep planner, notes and
    // hand-over keys + 18 deep-discovery keys + 23 vendor-read keys + 5 source-catalogue keys + 5 fetch retention keys
    // + 14 free-source keys + 7 catalogue probe keys + 14 job-run keys + 4 start-default and notes-grace keys (each
    // group is pinned in its own spec), the SerpAPI daily cap, the 2 Brave passage budgets, 2 option keys, 2 reuse keys,
    // the paid-vendor daily cap, 4 alert thresholds, 3 share-link keys, 3 owner-pause keys, 3 search-routing keys, 2 new-site stop keys, the gap rounds that ask social and the translation cache time.
    expect(researchSettingsRegistry.definitions).toHaveLength(236);
    // The report hand-over is on by default: the chat writer is on main before this ships (ADR-307).
    expect(researchSettingsRegistry.settings.handoverEnabled.default).toBe(true);
    expect(keys.every((key) => key.startsWith('research.'))).toBe(true);
  });
});
